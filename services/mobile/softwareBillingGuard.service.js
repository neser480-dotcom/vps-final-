"use strict";

const db = require("../../config/database");

/**
 * Mirrors the web software-billing rule:
 * - unpaid registration invoice requires payment immediately;
 * - monthly billing blocks only after due_date (or if due_date is missing).
 * The caller must exempt super_admin.
 */
async function getMobileAdminBillingStatus(userId, companyId) {
    const [rows] = await db.execute(
        `SELECT billing_type, due_date, status
         FROM software_billing_notifications
         WHERE user_id = ? AND company_id = ? AND status = 'unpaid'
         ORDER BY
           CASE WHEN billing_type = 'registration' THEN 0 ELSE 1 END,
           id DESC
         LIMIT 1`,
        [Number(userId), Number(companyId)]
    );

    const billing = rows[0] || null;
    if (!billing) return { expired: false, billing: null };

    const type = String(billing.billing_type || "").toLowerCase();
    if (type === "registration") return { expired: true, billing };

    if (type !== "monthly") return { expired: false, billing };

    const [expiry] = await db.execute(
        "SELECT (? IS NULL OR ? <= NOW()) AS expired",
        [billing.due_date, billing.due_date]
    );

    return {
        expired: Number(expiry[0]?.expired || 0) === 1,
        billing
    };
}

module.exports = { getMobileAdminBillingStatus };
