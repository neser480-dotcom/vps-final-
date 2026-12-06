"use strict";

/*
| SMS AUTO APPLY
| A customer sends money to the ISP's bKash/Nagad/Rocket number and writes
| his Customer ID (or PPPoE username) as the reference. When the "money
| received" SMS reaches the forwarding phone, the customer is recharged and
| the line comes back - through the normal recharge flow.
|
| Off unless PAYMENT_SMS_AUTO_APPLY=1. Anything not 100% clear is left for
| manual review, never guessed.
*/

const db = require("../../config/database");
const recharge = require("../customers/customer-recharge.service");

const MAX_MONTHS = 12;

function enabled() {
    return String(process.env.PAYMENT_SMS_AUTO_APPLY || "") === "1";
}

function limits() {
    return {
        maxAmount: Number(process.env.PAYMENT_SMS_AUTO_MAX || 5000),
        perDay: Number(process.env.PAYMENT_SMS_AUTO_PER_DAY || 3),
        maxAgeMinutes: Number(process.env.PAYMENT_SMS_AUTO_MAX_AGE_MIN || 120)
    };
}

/* only money coming IN; "sent", "cash out", "payment to" never count */
function isIncoming(message) {
    const text = String(message || "");
    const incoming = /\b(received|cash\s*in|credited)\b|পেয়েছেন|জমা/i;
    const outgoing = /\b(sent|send\s*money\s*to|cash\s*out|payment\s*to|paid\s*to|bill\s*pay|recharge|withdraw)\b|পাঠিয়েছেন|ক্যাশ\s*আউট/i;
    return incoming.test(text) && !outgoing.test(text);
}

function parseReference(message) {
    const m = String(message || "").match(
        /(?:\bref(?:erence)?\b|রেফারেন্স)\s*[:#.\-]?\s*([A-Za-z0-9_.\-]{3,30})/i
    );
    return m ? m[1].replace(/[._\-]+$/, "") : null;
}

function normalizePhone(value) {
    const digits = String(value || "").replace(/\D/g, "");
    const m = digits.match(/(?:88)?(01[3-9]\d{8})$/);
    return m ? m[1] : null;
}

/* exact multiples of the monthly bill only: 1..12 months */
function monthsFor(amount, monthlyBill) {
    const bill = Number(monthlyBill);
    const paid = Number(amount);
    if (!(bill > 0) || !(paid > 0)) return null;
    const months = Math.round(paid / bill);
    if (months < 1 || months > MAX_MONTHS) return null;
    return Math.abs(months * bill - paid) < 0.005 ? months : null;
}

async function findCustomer(companyId, parsed, reference) {
    if (reference) {
        const [rows] = await db.query(
            `SELECT id, phone, monthly_bill, package_id FROM customers
             WHERE company_id = ? AND deleted_at IS NULL
               AND (customer_id = ? OR pppoe_username = ?) LIMIT 2`,
            [companyId, reference, reference]
        );
        if (rows.length === 1) return { customer: rows[0], by: "reference" };
        if (rows.length > 1) return { error: "Reference matches more than one customer." };
    }

    const phone = normalizePhone(parsed.payer_phone);
    if (phone) {
        const [rows] = await db.query(
            `SELECT id, phone, monthly_bill, package_id FROM customers
             WHERE company_id = ? AND deleted_at IS NULL
               AND RIGHT(REPLACE(REPLACE(phone,'-',''),' ',''), 11) = ? LIMIT 2`,
            [companyId, phone]
        );
        if (rows.length === 1) return { customer: rows[0], by: "phone" };
        if (rows.length > 1) return { error: "Sender number matches more than one customer." };
    }

    return { error: reference ? "No customer for this reference." : "No reference and no matching sender number." };
}

async function actorUserId(companyId) {
    const [rows] = await db.query(
        "SELECT id FROM users WHERE company_id = ? ORDER BY id ASC LIMIT 1",
        [companyId]
    );
    return rows[0] ? Number(rows[0].id) : 0;
}

async function mark(inboxId, status, note, customerId = null) {
    await db.query(
        "UPDATE payment_sms_inbox SET auto_status = ?, auto_note = ?, auto_customer_id = ? WHERE id = ?",
        [status, String(note).slice(0, 250), customerId, inboxId]
    );
    return { auto_status: status, auto_note: note };
}

async function apply({ inboxId, deviceId, message, parsed, receivedAt }) {
    if (!enabled()) return { auto_status: "none" };

    const lim = limits();

    try {
        const [devices] = await db.query(
            "SELECT company_id FROM payment_sms_devices WHERE device_id = ? AND enabled = 1 LIMIT 1",
            [deviceId]
        );
        if (!devices[0]) return mark(inboxId, "skipped", "Device is not registered for auto apply.");

        const companyId = Number(devices[0].company_id);

        if (!isIncoming(message)) return mark(inboxId, "skipped", "Not a money-received message.");
        if (parsed.amount > lim.maxAmount) return mark(inboxId, "skipped", "Amount above the auto limit.");

        const ageMin = (Date.now() - new Date(receivedAt).getTime()) / 60000;
        if (!(ageMin <= lim.maxAgeMinutes) || ageMin < -5) {
            return mark(inboxId, "skipped", "SMS is too old; review manually.");
        }

        const found = await findCustomer(companyId, parsed, parseReference(message));
        if (!found.customer) return mark(inboxId, "skipped", found.error);

        const customer = found.customer;
        const months = monthsFor(parsed.amount, customer.monthly_bill);
        if (!months) {
            return mark(inboxId, "skipped", "Amount is not an exact multiple of the monthly bill.", customer.id);
        }

        const [recent] = await db.query(
            `SELECT COUNT(*) AS n FROM payment_sms_applied
             WHERE customer_db_id = ? AND created_at >= (NOW() - INTERVAL 1 DAY)`,
            [customer.id]
        );
        if (Number(recent[0].n) >= lim.perDay) {
            return mark(inboxId, "skipped", "Daily auto limit for this customer reached.", customer.id);
        }

        const label = { bkash: "bKash", nagad: "Nagad", rocket: "Rocket" }[parsed.provider] || "Mobile Money";

        const result = await recharge.rechargeCustomer({
            user: { company_id: companyId, user_id: await actorUserId(companyId) },
            customerDbId: customer.id,
            input: {
                bill_type: "Bill",
                recharge_month: months,
                payment_method: label,
                discount: 0,
                comment: `${label} SMS auto ${parsed.trx_id} (${found.by})`
            },
            expectedAmount: parsed.amount,
            beforeCommit: async (conn, info) => {
                /* duplicate TrxID -> unique key error -> whole recharge rolls back */
                await conn.execute(
                    `INSERT INTO payment_sms_applied
                     (provider, trx_id, company_id, customer_db_id, inbox_id, payment_id, amount)
                     VALUES (?, ?, ?, ?, ?, ?, ?)`,
                    [parsed.provider, parsed.trx_id, companyId, customer.id, inboxId,
                     info && info.payment_id ? info.payment_id : null, parsed.amount]
                );
            }
        });

        await mark(inboxId, "applied", `Recharged ${months} month(s) via ${found.by}. payment ${result.payment_id || ""}`, customer.id);
        return { auto_status: "applied", customer_id: customer.id, months, payment_id: result.payment_id || null };

    } catch (error) {
        if (error && error.code === "ER_DUP_ENTRY") {
            return mark(inboxId, "skipped", "This TrxID was already applied.");
        }
        console.error("[sms-auto-apply]", error.message);
        return mark(inboxId, "failed", error.message || "Auto apply failed.");
    }
}

module.exports = { apply, isIncoming, parseReference, normalizePhone, monthsFor };
