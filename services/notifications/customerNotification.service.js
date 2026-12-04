"use strict";

const crypto = require("crypto");
const db = require("../../config/database");

let cachedCredentials = null;
let credentialsChecked = false;
let cachedAccessToken = "";
let accessTokenExpiresAt = 0;

function loadServiceAccount() {
    if (credentialsChecked) return cachedCredentials;
    credentialsChecked = true;
    try {
        let raw = process.env.FIREBASE_SERVICE_ACCOUNT_JSON || "";
        if (!raw && process.env.GOOGLE_APPLICATION_CREDENTIALS) {
            raw = require("fs").readFileSync(process.env.GOOGLE_APPLICATION_CREDENTIALS, "utf8");
        }
        if (!raw) return null;
        const credentials = JSON.parse(raw);
        if (credentials.private_key) credentials.private_key = credentials.private_key.replace(/\\n/g, "\n");
        if (!credentials.client_email || !credentials.private_key || !(process.env.FIREBASE_PROJECT_ID || credentials.project_id)) {
            throw new Error("Firebase service account is missing client_email, private_key or project_id.");
        }
        cachedCredentials = credentials;
    } catch (error) {
        console.error("[customer-notifications] Firebase credentials:", error.message);
        cachedCredentials = null;
    }
    return cachedCredentials;
}

function base64url(value) {
    return Buffer.from(value).toString("base64url");
}

async function getFcmAccessToken(credentials) {
    if (cachedAccessToken && Date.now() < accessTokenExpiresAt - 60000) return cachedAccessToken;
    const now = Math.floor(Date.now() / 1000);
    const header = base64url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
    const payload = base64url(JSON.stringify({
        iss: credentials.client_email,
        scope: "https://www.googleapis.com/auth/firebase.messaging",
        aud: "https://oauth2.googleapis.com/token",
        iat: now,
        exp: now + 3600
    }));
    const unsigned = header + "." + payload;
    const signature = crypto.sign("RSA-SHA256", Buffer.from(unsigned), credentials.private_key).toString("base64url");
    const assertion = unsigned + "." + signature;
    const response = await fetch("https://oauth2.googleapis.com/token", {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
            grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
            assertion
        })
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok || !result.access_token) {
        throw new Error(result.error_description || result.error || "Unable to obtain Firebase access token.");
    }
    cachedAccessToken = result.access_token;
    accessTokenExpiresAt = Date.now() + Number(result.expires_in || 3600) * 1000;
    return cachedAccessToken;
}

async function sendFcmMessage(credentials, token, payload) {
    const projectId = process.env.FIREBASE_PROJECT_ID || credentials.project_id;
    const accessToken = await getFcmAccessToken(credentials);
    const response = await fetch(
        `https://fcm.googleapis.com/v1/projects/${encodeURIComponent(projectId)}/messages:send`,
        {
            method: "POST",
            headers: {
                Authorization: `Bearer ${accessToken}`,
                "Content-Type": "application/json"
            },
            body: JSON.stringify({ message: { token, ...payload } })
        }
    );
    const result = await response.json().catch(() => ({}));
    if (!response.ok) {
        const details = Array.isArray(result.error?.details) ? result.error.details : [];
        const invalid = details.some(item => item.errorCode === "UNREGISTERED");
        return { success: false, invalid, error: result.error?.message || `FCM HTTP ${response.status}` };
    }
    return { success: true };
}

function tokenHash(token) {
    return crypto.createHash("sha256").update(String(token)).digest("hex");
}

async function getSettings(companyId) {
    const [rows] = await db.execute(
        "SELECT * FROM customer_notification_settings WHERE company_id = ? LIMIT 1",
        [Number(companyId)]
    );
    return rows[0] || {
        company_id: Number(companyId),
        notifications_enabled: 1,
        due_reminders_enabled: 1,
        due_days_before: 3,
        due_reminder_time: '09:00:00',
        overdue_repeat_days: 1,
        recharge_notifications_enabled: 1,
        payment_notifications_enabled: 1,
        ticket_notifications_enabled: 1,
        package_notifications_enabled: 1
    };
}

async function sendToCustomer({ companyId, customerPk, type, title, body, data = {}, dedupeKey = null }) {
    companyId = Number(companyId);
    customerPk = Number(customerPk);
    if (!companyId || !customerPk || !title || !body) return { created: false, sent: 0 };

    const settings = await getSettings(companyId);
    if (!Number(settings.notifications_enabled)) return { created: false, sent: 0 };
    const categoryFlag = {
        due_reminder: "due_reminders_enabled",
        recharge: "recharge_notifications_enabled",
        payment: "payment_notifications_enabled",
        ticket: "ticket_notifications_enabled",
        package: "package_notifications_enabled"
    }[type];
    if (categoryFlag && !Number(settings[categoryFlag])) return { created: false, sent: 0 };

    const [insert] = await db.execute(
        `INSERT IGNORE INTO customer_notifications
         (company_id, customer_pk, notification_type, title, body, data_json, dedupe_key, sent_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, NOW())`,
        [companyId, customerPk, String(type).slice(0, 40), String(title).slice(0, 180),
            String(body).slice(0, 1000), JSON.stringify(data || {}), dedupeKey]
    );
    if (!insert.affectedRows) return { created: false, sent: 0 };

    const [devices] = await db.execute(
        `SELECT id, fcm_token FROM customer_notification_devices
         WHERE company_id = ? AND customer_pk = ? AND is_active = 1`,
        [companyId, customerPk]
    );
    if (!devices.length) return { created: true, sent: 0 };

    const credentials = loadServiceAccount();
    if (!credentials) return { created: true, sent: 0, pushConfigured: false };

    let sent = 0;
    const messageData = Object.fromEntries(
        Object.entries(data || {}).map(([key, value]) => [String(key), String(value)])
    );
    for (const device of devices) {
        try {
            const result = await sendFcmMessage(credentials, device.fcm_token, {
                notification: { title: String(title), body: String(body) },
                data: messageData,
                android: { priority: "HIGH" },
                webpush: {
                    notification: { title: String(title), body: String(body), icon: "/favicon.ico" },
                    fcm_options: { link: "https://app.amaderbill.com/customer-portal" }
                }
            });
            if (result.success) sent += 1;
            else if (result.invalid) {
                await db.execute(
                    "UPDATE customer_notification_devices SET is_active = 0 WHERE id = ?",
                    [device.id]
                );
            } else {
                console.error("[customer-notifications] FCM send failed:", result.error);
            }
        } catch (error) {
            console.error("[customer-notifications] FCM send failed:", error.message);
        }
    }
    return { created: true, sent, pushConfigured: true };
}

async function registerDevice({ companyId, customerPk, token, platform, deviceName }) {
    token = String(token || "").trim();
    platform = ["android", "ios", "web"].includes(String(platform)) ? String(platform) : "android";
    if (token.length < 20 || token.length > 4096) {
        const error = new Error("Invalid notification token.");
        error.status = 400;
        throw error;
    }
    await db.execute(
        `INSERT INTO customer_notification_devices
         (company_id, customer_pk, token_hash, fcm_token, platform, device_name, is_active, last_seen_at)
         VALUES (?, ?, ?, ?, ?, ?, 1, NOW())
         ON DUPLICATE KEY UPDATE company_id = VALUES(company_id),
           customer_pk = VALUES(customer_pk), fcm_token = VALUES(fcm_token),
           platform = VALUES(platform), device_name = VALUES(device_name),
           is_active = 1, last_seen_at = NOW()`,
        [Number(companyId), Number(customerPk), tokenHash(token), token, platform,
            String(deviceName || "").slice(0, 120) || null]
    );
    return true;
}

async function unregisterDevice({ companyId, customerPk, token }) {
    const tokenValue = String(token || "").trim();
    if (!tokenValue) return false;
    await db.execute(
        `UPDATE customer_notification_devices SET is_active = 0
         WHERE company_id = ? AND customer_pk = ? AND token_hash = ?`,
        [Number(companyId), Number(customerPk), tokenHash(tokenValue)]
    );
    return true;
}

async function listForCustomer(companyId, customerPk, limit = 50) {
    const safeLimit = Math.max(1, Math.min(100, Number(limit) || 50));
    const [rows] = await db.execute(
        `SELECT id, notification_type, title, body, data_json, is_read, created_at
         FROM customer_notifications
         WHERE company_id = ? AND customer_pk = ?
         ORDER BY id DESC LIMIT ${safeLimit}`,
        [Number(companyId), Number(customerPk)]
    );
    const [[count]] = await db.execute(
        `SELECT COUNT(*) AS unread FROM customer_notifications
         WHERE company_id = ? AND customer_pk = ? AND is_read = 0`,
        [Number(companyId), Number(customerPk)]
    );
    return {
        notifications: rows.map(row => ({
            ...row,
            data: (() => { try { return JSON.parse(row.data_json || "{}"); } catch (_) { return {}; } })()
        })),
        unread: Number(count.unread || 0)
    };
}

async function markRead(companyId, customerPk, id = null) {
    if (id === null) {
        await db.execute(
            "UPDATE customer_notifications SET is_read = 1 WHERE company_id = ? AND customer_pk = ? AND is_read = 0",
            [Number(companyId), Number(customerPk)]
        );
    } else {
        await db.execute(
            "UPDATE customer_notifications SET is_read = 1 WHERE id = ? AND company_id = ? AND customer_pk = ?",
            [Number(id), Number(companyId), Number(customerPk)]
        );
    }
}

module.exports = { getSettings, sendToCustomer, registerDevice, unregisterDevice, listForCustomer, markRead };
