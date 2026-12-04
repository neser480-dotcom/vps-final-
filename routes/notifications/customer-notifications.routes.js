"use strict";

const express = require("express");
const db = require("../../config/database");
const notifications = require("../../services/notifications/customerNotification.service");

const router = express.Router();

function requireAuth(req, res, next) {
    if (!req.session || !req.session.user_id) {
        return res.status(401).json({ success: false, message: "আবার লগইন করুন।" });
    }
    next();
}
function companyId(req) {
    const id = Number(req.session.company_id || 0);
    return Number.isInteger(id) && id > 0 ? id : 0;
}
function canManage(req) {
    const role = String(req.session.role || "").trim().toLowerCase().replace(/[\s_-]+/g, "");
    return ["superadmin", "admin", "companyadmin", "owner"].includes(role);
}

router.use(requireAuth);

router.get("/settings", async (req, res, next) => {
    try {
        if (!canManage(req) || !companyId(req)) return res.status(403).json({ success: false, message: "অনুমতি নেই।" });
        res.json({ success: true, settings: await notifications.getSettings(companyId(req)) });
    } catch (error) { next(error); }
});

router.put("/settings", async (req, res, next) => {
    try {
        if (!canManage(req) || !companyId(req)) return res.status(403).json({ success: false, message: "অনুমতি নেই।" });
        const body = req.body || {};
        const bit = key => body[key] === true || body[key] === 1 || body[key] === "1" ? 1 : 0;
        const beforeDays = Math.max(0, Math.min(30, Number.parseInt(body.due_days_before, 10) || 0));
        const repeatDays = Math.max(1, Math.min(30, Number.parseInt(body.overdue_repeat_days, 10) || 1));
        const reminderTime = String(body.due_reminder_time || "09:00").trim();
        if (!/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(reminderTime)) {
            return res.status(400).json({ success: false, message: "রিমাইন্ডারের সঠিক সময় দিন।" });
        }
        await db.execute(
            `INSERT INTO customer_notification_settings
             (company_id, notifications_enabled, due_reminders_enabled, due_days_before, due_reminder_time,
              overdue_repeat_days, recharge_notifications_enabled, payment_notifications_enabled,
              ticket_notifications_enabled, package_notifications_enabled, updated_by)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
             ON DUPLICATE KEY UPDATE notifications_enabled = VALUES(notifications_enabled),
              due_reminders_enabled = VALUES(due_reminders_enabled),
              due_days_before = VALUES(due_days_before), due_reminder_time = VALUES(due_reminder_time),
              overdue_repeat_days = VALUES(overdue_repeat_days),
              recharge_notifications_enabled = VALUES(recharge_notifications_enabled),
              payment_notifications_enabled = VALUES(payment_notifications_enabled),
              ticket_notifications_enabled = VALUES(ticket_notifications_enabled),
              package_notifications_enabled = VALUES(package_notifications_enabled),
              updated_by = VALUES(updated_by)`,
            [companyId(req), bit("notifications_enabled"), bit("due_reminders_enabled"), beforeDays,
                reminderTime + ":00", repeatDays, bit("recharge_notifications_enabled"), bit("payment_notifications_enabled"),
                bit("ticket_notifications_enabled"), bit("package_notifications_enabled"), Number(req.session.user_id)]
        );
        res.json({ success: true, settings: await notifications.getSettings(companyId(req)) });
    } catch (error) { next(error); }
});

router.get("/history", async (req, res, next) => {
    try {
        if (!canManage(req) || !companyId(req)) return res.status(403).json({ success: false, message: "অনুমতি নেই।" });
        const limit = Math.max(1, Math.min(100, Number.parseInt(req.query.limit, 10) || 50));
        const [rows] = await db.execute(
            `SELECT n.id, n.customer_pk, COALESCE(NULLIF(c.name, ''), c.customer_id, CONCAT('Customer #', n.customer_pk)) AS customer_name,
                    n.notification_type, n.title, n.body, n.is_read, n.sent_at, n.created_at
             FROM customer_notifications n
             LEFT JOIN customers c ON c.id = n.customer_pk AND c.company_id = n.company_id
             WHERE n.company_id = ?
             ORDER BY n.id DESC LIMIT ${limit}`,
            [companyId(req)]
        );
        const [[summary]] = await db.execute(
            "SELECT COUNT(*) AS total, SUM(is_read = 0) AS unread FROM customer_notifications WHERE company_id = ?",
            [companyId(req)]
        );
        return res.json({ success: true, data: rows, summary: { total: Number(summary.total || 0), unread: Number(summary.unread || 0) } });
    } catch (error) { next(error); }
});

router.post("/broadcast", async (req, res, next) => {
    try {
        if (!canManage(req) || !companyId(req)) return res.status(403).json({ success: false, message: "অনুমতি নেই।" });
        const title = String(req.body?.title || "").trim().slice(0, 180);
        const body = String(req.body?.body || "").trim().slice(0, 1000);
        const audience = ["due", "single"].includes(String(req.body?.audience || "")) ? String(req.body.audience) : "all";
        const customerPk = Number(req.body?.customer_id || 0);
        if (!title || !body) return res.status(400).json({ success: false, message: "শিরোনাম ও বার্তা লিখুন।" });
        if (audience === "single" && (!Number.isInteger(customerPk) || customerPk < 1)) {
            return res.status(400).json({ success: false, message: "সঠিক Customer ID দিন।" });
        }
        const [created] = await db.execute(
            "INSERT INTO customer_notification_broadcasts (company_id, created_by, title, body, audience) VALUES (?, ?, ?, ?, ?)",
            [companyId(req), Number(req.session.user_id), title, body, audience]
        );
        const [customers] = await db.execute(
            `SELECT id FROM customers
             WHERE company_id = ? AND deleted_at IS NULL
               ${audience === "due" ? "AND balance < 0" : ""}
               ${audience === "single" ? "AND id = ?" : ""}
             ORDER BY id ASC`,
            audience === "single" ? [companyId(req), customerPk] : [companyId(req)]
        );
        let createdCount = 0;
        for (let i = 0; i < customers.length; i += 25) {
            const batch = customers.slice(i, i + 25);
            const results = await Promise.all(batch.map(customer => notifications.sendToCustomer({
                companyId: companyId(req),
                customerPk: Number(customer.id),
                type: "announcement",
                title,
                body,
                data: { route: "notifications", broadcast_id: String(created.insertId) },
                dedupeKey: `broadcast:${created.insertId}`
            }).catch(error => {
                console.error("[customer-notifications] broadcast:", error.message);
                return { created: false };
            })));
            createdCount += results.filter(result => result.created).length;
        }
        res.json({ success: true, broadcast_id: created.insertId, recipients: customers.length, notifications_created: createdCount });
    } catch (error) { next(error); }
});

module.exports = router;
