"use strict";
const crypto = require("crypto");
const db = require("../../config/database");

function safeEqual(a, b) {
    const left = Buffer.from(String(a || ""));
    const right = Buffer.from(String(b || ""));
    return left.length >= 32 && left.length === right.length && crypto.timingSafeEqual(left, right);
}
async function authorize(req, deviceId) {
    const expected = process.env.PAYMENT_SMS_GATEWAY_TOKEN || "";
    const header = String(req.get("authorization") || "");
    const match = header.match(/^Bearer\\s+(.+)$/i);
    if (match && safeEqual(expected, match[1].trim())) return true;
    if (!match || !deviceId) return false;
    return require("./smsResponderAuth").authorizeDevice(req, deviceId);
}
function parseSms(message, sender) {
    const text = String(message || "").slice(0, 4000);
    const upper = text.toUpperCase();
    const providerSource = `${String(sender || "")} ${upper}`.toUpperCase();
    let provider = "unknown";
    if (/BKASH|B-KASH/.test(providerSource)) provider = "bkash";
    else if (/NAGAD/.test(providerSource)) provider = "nagad";
    else if (/ROCKET|DBBL/.test(providerSource)) provider = "rocket";
    const trx = text.match(/(?:TRX(?:ID)?|TXN(?:ID)?|TRANSACTION\s*ID)\s*[:#-]?\s*([A-Z0-9]{6,30})/i);
    const amount = text.match(/(?:BDT|TK\.?|৳)\s*([0-9,]+(?:\.[0-9]{1,2})?)|([0-9,]+(?:\.[0-9]{1,2})?)\s*(?:BDT|TK\.?|টাকা)/i);
    const phone = text.match(/(?:from|sender|প্রেরক)\s*[:\-]?\s*(01[3-9]\d{8})/i);
    const amountText = amount ? (amount[1] || amount[2]).replace(/,/g, "") : null;
    return { provider, sender: String(sender || "").slice(0, 80), trx_id: trx ? trx[1].toUpperCase() : null,
        amount: amountText && Number.isFinite(Number(amountText)) ? Number(amountText) : null,
        payer_phone: phone ? phone[1] : null };
}
function isAcceptableSms(parsed, message) {
    const text = String(message || "");
    const sensitive = /\b(?:otp|one[ -]?time password|verification code|login code|password|pin)\b|ওটিপি|পিন|পাসওয়ার্ড/i;
    return !sensitive.test(text) &&
        ["bkash", "nagad", "rocket"].includes(parsed.provider) &&
        Boolean(parsed.trx_id) &&
        Number.isFinite(parsed.amount) &&
        parsed.amount > 0;
}
async function ingest(req) {
    const body = req.body || {};
    const message = String(body.message || body.text || "").trim();
    const sender = String(body.sender || body.from || "").trim();
    const deviceId = String(body.device_id || body.deviceId || "").trim().slice(0, 100);
    if (!await authorize(req, deviceId)) { const e = new Error("Unauthorized SMS gateway."); e.status = 401; throw e; }
    const receivedAt = body.received_at ? new Date(body.received_at) : new Date();
    if (!message || message.length > 4000 || !sender || !deviceId || Number.isNaN(receivedAt.getTime())) {
        const e = new Error("message, sender, device_id and valid received_at are required."); e.status = 400; throw e;
    }
    const parsed = parseSms(message, sender);
    if (!isAcceptableSms(parsed, message)) {
        const e = new Error("Only recognizable bKash, Nagad or Rocket payment notifications with a TrxID and positive amount are accepted. Authentication messages are rejected.");
        e.status = 422;
        throw e;
    }
    const fingerprint = crypto.createHash("sha256").update([deviceId, sender, message].join("\n")).digest("hex");
    let candidates = [];
    if (parsed.amount !== null) {
        const [rows] = await db.execute(
            "SELECT id, transaction_id, company_id, scope, purpose, amount, status, created_at FROM payment_transactions WHERE status IN ('pending','verified','needs_review') AND applied_at IS NULL AND amount = ? AND created_at >= (NOW() - INTERVAL 48 HOUR) ORDER BY created_at DESC LIMIT 20",
            [parsed.amount]
        );
        candidates = rows;
    }
    const [result] = await db.execute(
        "INSERT INTO payment_sms_inbox (fingerprint, device_id, sender, message_body, provider, provider_trx_id, amount, payer_phone, received_at, candidate_transactions, review_status) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending_review') ON DUPLICATE KEY UPDATE id = LAST_INSERT_ID(id)",
        [fingerprint, deviceId, sender, message, parsed.provider, parsed.trx_id, parsed.amount, parsed.payer_phone, receivedAt, JSON.stringify(candidates)]
    );
    const duplicate = result.affectedRows === 0 || result.affectedRows === 2;
    let auto = { auto_status: "none" };
    if (!duplicate) {
        auto = await require("./paymentSmsAutoApply.service").apply({
            inboxId: result.insertId, deviceId, message, parsed, receivedAt
        });
    }
    const applied = auto.auto_status === "applied";
    return { id: result.insertId, duplicate,
        parsed, candidate_count: candidates.length, review_required: !applied, payment_applied: applied, auto };
}
module.exports = { ingest, parseSms, isAcceptableSms };
