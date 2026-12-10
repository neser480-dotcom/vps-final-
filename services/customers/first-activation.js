"use strict";

/*
| FIRST ACTIVATION
| A new customer is added as blocked/Expired. The first full recharge takes
| one month from the balance right away and starts the cycle from that moment.
| "New" = Expired and no earlier (not cancelled) payment.
*/

/* "YYYY-MM-DD HH:mm:ss" in Bangladesh time */
function dhakaNow(date = new Date()) {
    return new Intl.DateTimeFormat("sv-SE", {
        timeZone: "Asia/Dhaka",
        year: "numeric", month: "2-digit", day: "2-digit",
        hour: "2-digit", minute: "2-digit", second: "2-digit",
        hourCycle: "h23"
    }).format(date);
}

/* +1 month, month-end clamped (Jan 31 -> Feb 28/29) */
function plusOneMonth(stamp) {
    const [day, time] = stamp.split(" ");
    const [y, m, d] = day.split("-").map(Number);
    const last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
    const next = new Date(Date.UTC(y, m, Math.min(d, last)));
    return `${next.toISOString().slice(0, 10)} ${time}`;
}

/*
 * First activation follows the customer's saved monthly billing-cycle day.
 * If that date has passed, advance it by one clamped calendar month. If it is
 * still ahead, keep it. Only customers without a valid cycle start from today.
 */
function monthlyActivationUntil(billingCycle, now = new Date()) {
    const nowStamp = dhakaNow(now);
    const today = nowStamp.slice(0, 10);
    const rawCycle = billingCycle instanceof Date
        ? dhakaNow(billingCycle)
        : String(billingCycle || "").trim();
    const match = /^(\d{4}-\d{2}-\d{2})(?:[ T](\d{2}:\d{2}:\d{2}))?/.exec(rawCycle);

    if (match) {
        const cycleDate = match[1];
        const cycleTime = match[2] || nowStamp.slice(11);
        const cycleStamp = `${cycleDate} ${cycleTime}`;
        return cycleDate <= today ? plusOneMonth(cycleStamp) : cycleStamp;
    }

    return plusOneMonth(nowStamp);
}

/* call BEFORE the new payment row is inserted, inside the same transaction */
async function firstActivation(conn, { customerId, status, balance, monthlyBill, billingCycle }) {
    if (String(status || "").toLowerCase() !== "expired") return null;
    if (!(monthlyBill > 0) || balance < monthlyBill) return null;

    const [rows] = await conn.query(
        `SELECT id FROM payments
         WHERE customer_id = ? AND deleted_at IS NULL AND payment_cancelled_at IS NULL
         LIMIT 1`,
        [customerId]
    );

    if (rows.length) return null;

    return {
        balance: Math.round((balance - monthlyBill) * 100) / 100,
        until: monthlyActivationUntil(billingCycle)
    };
}

module.exports = { dhakaNow, plusOneMonth, monthlyActivationUntil, firstActivation };
