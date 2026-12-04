"use strict";

const db = require("../../config/database");
const notifications = require("./customerNotification.service");

const EVERY_MS = 15 * 60 * 1000;
let started = false;
let running = false;

async function tick() {
    if (running) return;
    running = true;
    let conn = null;
    try {
        conn = await db.getConnection();
        const [[lock]] = await conn.query("SELECT GET_LOCK('amaderbill_customer_due_reminders', 0) AS ok");
        if (Number(lock.ok) !== 1) return;
        try {
            const [rows] = await conn.query(
                `SELECT c.id, c.company_id, c.customer_id, c.name, c.balance, DATE_FORMAT(COALESCE(c.promise_date, c.billing_cycle), '%Y-%m-%d') AS reminder_date,
                        COALESCE(s.due_reminders_enabled, 1) AS due_reminders_enabled,
                        COALESCE(s.due_days_before, 3) AS due_days_before,
                        COALESCE(s.due_reminder_time, '09:00:00') AS due_reminder_time,
                        GREATEST(1, COALESCE(s.overdue_repeat_days, 1)) AS overdue_repeat_days,
                        DATE_FORMAT(CONVERT_TZ(UTC_TIMESTAMP(), '+00:00', '+06:00'), '%Y-%m-%d') AS today,
                        (DATE(COALESCE(c.promise_date, c.billing_cycle)) < DATE(CONVERT_TZ(UTC_TIMESTAMP(), '+00:00', '+06:00'))) AS is_overdue
                 FROM customers c
                 LEFT JOIN customer_notification_settings s ON s.company_id = c.company_id
                 WHERE c.deleted_at IS NULL
                   AND c.company_id > 0
                   AND c.balance < 0
                   AND COALESCE(c.promise_date, c.billing_cycle) IS NOT NULL
                   AND COALESCE(s.notifications_enabled, 1) = 1
                   AND COALESCE(s.due_reminders_enabled, 1) = 1
                   AND TIME(CONVERT_TZ(UTC_TIMESTAMP(), '+00:00', '+06:00')) >= COALESCE(s.due_reminder_time, '09:00:00')
                   AND (
                     DATEDIFF(DATE(COALESCE(c.promise_date, c.billing_cycle)), DATE(CONVERT_TZ(UTC_TIMESTAMP(), '+00:00', '+06:00'))) = COALESCE(s.due_days_before, 3)
                     OR (
                       DATE(COALESCE(c.promise_date, c.billing_cycle)) < DATE(CONVERT_TZ(UTC_TIMESTAMP(), '+00:00', '+06:00'))
                       AND MOD(DATEDIFF(DATE(CONVERT_TZ(UTC_TIMESTAMP(), '+00:00', '+06:00')), DATE(COALESCE(c.promise_date, c.billing_cycle))),
                               GREATEST(1, COALESCE(s.overdue_repeat_days, 1))) = 0
                     )
                   )
                 ORDER BY c.id ASC`
            );
            for (let i = 0; i < rows.length; i += 25) {
                const batch = rows.slice(i, i + 25);
                await Promise.all(batch.map(async c => {
                    try {
                        const due = Math.abs(Number(c.balance) || 0);
                        const overdue = Number(c.is_overdue) === 1;
                        const today = String(c.today);
                        const title = overdue ? "আপনার বিল বকেয়া রয়েছে" : "বিল পরিশোধের রিমাইন্ডার";
                        const body = overdue
                            ? `${c.name || "গ্রাহক"}, আপনার ${due.toFixed(0)} টাকা বকেয়া রয়েছে। অনুগ্রহ করে বিল পরিশোধ করুন।`
                            : `${c.name || "গ্রাহক"}, ${due.toFixed(0)} টাকা বকেয়া বিলের নির্ধারিত তারিখ ${String(c.reminder_date).slice(0, 10)}।`;
                        await notifications.sendToCustomer({
                            companyId: c.company_id,
                            customerPk: c.id,
                            type: "due_reminder",
                            title,
                            body,
                            data: { route: "payment", due: String(due), customer_id: String(c.customer_id || "") },
                            dedupeKey: `due:${overdue ? "overdue" : "before"}:${today}`
                        });
                    } catch (error) {
                        console.error("[customer-due-reminders] customer", c.id, error.message);
                    }
                }));
            }
        } finally {
            await conn.query("SELECT RELEASE_LOCK('amaderbill_customer_due_reminders')");
        }
    } catch (error) {
        console.error("[customer-due-reminders] error:", error.message);
    } finally {
        if (conn) conn.release();
        running = false;
    }
}

function start() {
    if (started) return;
    started = true;
    setTimeout(tick, 45 * 1000).unref();
    setInterval(tick, EVERY_MS).unref();
}

module.exports = { start, tick };
