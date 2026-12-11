"use strict";
/*
|--------------------------------------------------------------------------
| CUSTOMER RECHARGE SERVICE
|--------------------------------------------------------------------------
| Single and Bulk Customer Recharge
|
| Balance convention:
|   -500 = Due
|      0 = Paid
|   +500 = Advance credit
|
| Monthly payment amount:
|   Selected months - Discount; first offsets arrears, then becomes wallet credit
| Daily payment amount:
|   Subscription amount - Discount + collected previous due
|
| Billing rules:
|   - Existing billing_cycle remains the date anchor,
|     even when that date has passed.
|   - If billing_cycle is missing/invalid, use today.
|   - promise_date normally remains independent; it follows billing_cycle
|     when a Monthly Bill recharge clears the current month's full due.
|   - Month-end dates are clamped (Jan 31 + 1 month = Feb 28/29).
|--------------------------------------------------------------------------
*/

const db = require("../../config/database");
const ppp = require("../ppp.service");
const { firstActivation } = require("./first-activation");

const BILL_TYPES = ["Bill", "Advance"];
const BILLING_TYPES = ["Monthly", "Daily"];
const PAYMENT_METHODS = ["Hand Cash", "Bkash", "Nagad", "Bank"];

class RechargeError extends Error {
    constructor(message) {
        super(message);
        this.name = "RechargeError";
    }
}

/*
|--------------------------------------------------------------------------
| DATE HELPERS
|--------------------------------------------------------------------------
*/

function pad(n) {
    return String(n).padStart(2, "0");
}

function formatDate(date) {
    if (!(date instanceof Date) || Number.isNaN(date.getTime())) {
        throw new RechargeError("Invalid date.");
    }

    return [
        date.getFullYear(),
        pad(date.getMonth() + 1),
        pad(date.getDate())
    ].join("-");
}

/*
 * Extract YYYY-MM-DD without allowing JavaScript to interpret a
 * MySQL DATE string as a UTC timestamp.
 */
/*
 * Promise date handling.
 * A date-only value (00:00:00) is valid for the whole day.
 * If there is no promise date, the billing cycle date is used.
 */
function endOfDate(value) {

    if (!value) return NaN;

    const d = value instanceof Date
        ? value
        : new Date(String(value).replace(" ", "T"));

    const t = d.getTime();

    if (!Number.isFinite(t) || d.getFullYear() < 1971) return NaN;

    const midnight =
        d.getHours() === 0 && d.getMinutes() === 0 && d.getSeconds() === 0;

    return midnight ? t + 86400000 : t;
}

function promiseNotEnded(customer) {

    let end = endOfDate(customer.promise_date);

    if (!Number.isFinite(end)) end = endOfDate(customer.billing_cycle);

    return Number.isFinite(end) && end > Date.now();
}

function timePartOf(value) {

    if (!value) return "";

    if (value instanceof Date && !Number.isNaN(value.getTime())) {
        const pad = n => String(n).padStart(2, "0");
        return `${pad(value.getHours())}:${pad(value.getMinutes())}:${pad(value.getSeconds())}`;
    }

    const m = String(value).match(/(\d{2}:\d{2}:\d{2})/);

    return m ? m[1] : "";
}

function dateString(value) {
    if (value instanceof Date) {
        if (Number.isNaN(value.getTime())) {
            return "";
        }

        return formatDate(value);
    }

    const valueString = String(value ?? "").trim();

    const match = /^(\d{4}-\d{2}-\d{2})(?:$|[ T])/.exec(valueString);

    return match ? match[1] : "";
}

function parseDate(value) {
    const text = dateString(value);

    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);

    if (!match) {
        return null;
    }

    const year = Number(match[1]);
    const month = Number(match[2]);
    const day = Number(match[3]);

    const date = new Date(year, month - 1, day);

    if (
        date.getFullYear() !== year ||
        date.getMonth() !== month - 1 ||
        date.getDate() !== day
    ) {
        return null;
    }

    return date;
}

function daysInMonth(year, month1) {
    return new Date(year, month1, 0).getDate();
}

/*
 * Adds months while preserving the original day whenever possible.
 *
 * Examples:
 *   Jan 31 + 1 month = Feb 28/29
 *   Mar 31 + 1 month = Apr 30
 *   Nov 03 + 1 month = Dec 03
 */
function addMonthsClamped(date, months) {
    if (!(date instanceof Date) || Number.isNaN(date.getTime())) {
        throw new RechargeError("Invalid billing-cycle date.");
    }

    if (!Number.isInteger(months) || months < 1) {
        throw new RechargeError("Invalid recharge month.");
    }

    const originalDay = date.getDate();

    const target = new Date(
        date.getFullYear(),
        date.getMonth() + months,
        1
    );

    target.setDate(
        Math.min(
            originalDay,
            daysInMonth(
                target.getFullYear(),
                target.getMonth() + 1
            )
        )
    );

    return target;
}

function addMonths(date, months) {
    return addMonthsClamped(date, months);
}

/*
 * First month to show on a recharge form:
 * current month minus the number of unpaid months, then skip any
 * complete months already covered by positive wallet balance.
 * The billing-cycle day remains a separate date anchor.
 */
function rechargeMonthStart(todayDate, dueMonths, heldMonths) {
    const arrearsOffset = Math.max(0, Number(dueMonths) - 1);
    return new Date(
        todayDate.getFullYear(),
        todayDate.getMonth() - arrearsOffset + Math.max(0, Number(heldMonths) || 0),
        1
    );
}

/*
 * First month that has not been consumed yet. After the auto job takes a
 * month from the balance, billing_cycle moves into a later month and the
 * balance can be 0 - the current month must not be offered again.
 */
function firstUnpaidMonth(todayDate, customer) {
    const current = new Date(todayDate.getFullYear(), todayDate.getMonth(), 1);
    const cycle = parseDate(dateString(customer.billing_cycle));

    const paid =
        String(customer.payment_status || "").toLowerCase() === "paid" &&
        Number(customer.balance || 0) >= 0;

    if (!paid || !cycle) return current;

    const cycleMonth = new Date(cycle.getFullYear(), cycle.getMonth(), 1);

    return cycleMonth > current ? cycleMonth : current;
}

function monthInRange(monthDate, startDate, endDate) {
    if (!(monthDate instanceof Date) || !(startDate instanceof Date) || !(endDate instanceof Date)) {
        return false;
    }
    const monthIndex = monthDate.getFullYear() * 12 + monthDate.getMonth();
    const startIndex = startDate.getFullYear() * 12 + startDate.getMonth();
    const endIndex = endDate.getFullYear() * 12 + endDate.getMonth();
    return monthIndex >= startIndex && monthIndex <= endIndex;
}

function isCurrentMonthSelected(todayDate, startDate, endDate) {
    return !!endDate && monthInRange(todayDate, startDate, endDate);
}

function addDays(date, days) {
    if (!(date instanceof Date) || Number.isNaN(date.getTime())) {
        throw new RechargeError("Invalid billing-cycle date.");
    }

    if (!Number.isInteger(days) || days < 1) {
        throw new RechargeError("Invalid number of days.");
    }

    const result = new Date(date.getTime());
    result.setDate(result.getDate() + days);

    return result;
}

/*
 * Existing customers keep their original billing-cycle anchor on daily
 * recharge. New customers without an anchor start from today.
 */
function dailyRechargeEndDate(todayDate, billingCycle, days) {
    const savedCycle = parseDate(dateString(billingCycle));
    return addDays(savedCycle || todayDate, days);
}

function money(value) {
    const number = Number(value);

    const safe = Number.isFinite(number) ? number : 0;

    return Number.isInteger(safe) ? String(safe) : safe.toFixed(2);
}

function roundMoney(value) {
    return Math.round((Number(value) + Number.EPSILON) * 100) / 100;
}

/*
 * Monthly payments settle arrears first. Any amount beyond the arrears
 * remains as wallet credit for the promise-date auto-renewal.
 */
function monthlyRechargePaymentStatus(customerStatus, currentPaymentStatus) {
    // Every successful monthly recharge is recorded as paid.
    // Wallet credit remains available for promise-date auto deduction.
    return "paid";
}

function shouldAdvanceMonthlyCycleAfterSettlement({
    isDeposit,
    billingType,
    previousDue,
    dueLeft,
    currentMonthSelected
} = {}) {
    return !isDeposit &&
        billingType === "Monthly" &&
        Number(previousDue) > 0 &&
        Number(dueLeft) <= 0.009 &&
        currentMonthSelected === true;
}

function monthlyRechargePromiseDate({
    advanceMonthlyCycle,
    existingPromiseDate,
    newBillingCycle,
    isDeposit
} = {}) {
    if (!isDeposit && advanceMonthlyCycle) {
        return newBillingCycle ?? existingPromiseDate ?? null;
    }
    return existingPromiseDate ?? null;
}

function calculateMonthlySettlement(currentBalance, paymentAmount, monthlyBill, currentMonthSelected = false) {
    const balanceBefore = roundMoney(Number(currentBalance) || 0);
    const payment = roundMoney(Math.max(0, Number(paymentAmount) || 0));
    const bill = roundMoney(Math.max(0, Number(monthlyBill) || 0));
    const previousDue = roundMoney(Math.max(0, -balanceBefore));
    const dueCollected = roundMoney(Math.min(previousDue, payment));
    const dueLeft = roundMoney(previousDue - dueCollected);
    const balance = roundMoney(balanceBefore + payment);

    return {
        balance,
        dueCollected,
        dueLeft,
        walletBalance: Math.max(0, balance),
        paid: bill > 0 && (balance >= bill || (currentMonthSelected && balance >= 0))
    };
}

function escapeHtml(value) {
    return String(value ?? "")
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#039;");
}

/*
|--------------------------------------------------------------------------
| COMPANY
|--------------------------------------------------------------------------
*/

async function resolveCompanyId(user) {
    let companyId = Number(user?.company_id || 0);

    if (companyId > 0) {
        return companyId;
    }

    const userId = Number(user?.user_id || 0);

    if (!Number.isInteger(userId) || userId <= 0) {
        throw new RechargeError("Company information missing.");
    }

    const [rows] = await db.query(
        `SELECT company_id
         FROM users
         WHERE id = ?
         LIMIT 1`,
        [userId]
    );

    companyId = Number(rows[0]?.company_id || 0);

    if (companyId > 0 && user) {
        user.company_id = companyId;
    }

    if (companyId <= 0) {
        throw new RechargeError("Company information missing.");
    }

    return companyId;
}

/*
|--------------------------------------------------------------------------
| INPUT VALIDATION
|--------------------------------------------------------------------------
*/

function normalizeInput(body = {}) {
    const billType = String(body.bill_type || "Bill").trim();

    if (!BILL_TYPES.includes(billType)) {
        throw new RechargeError("Invalid bill type.");
    }

    const billingType = String(
        body.billing_type || "Monthly"
    ).trim();

    if (!BILLING_TYPES.includes(billingType)) {
        throw new RechargeError("Invalid billing type.");
    }

    const rechargeMonth = Number.parseInt(
        body.recharge_month ?? 1,
        10
    );

    if (
        !Number.isInteger(rechargeMonth) ||
        rechargeMonth < 1 ||
        rechargeMonth > 12
    ) {
        throw new RechargeError("Invalid recharge month.");
    }

    const selectedRunningMonth = String(
        body.selected_running_month || ""
    ).trim();

    if (
        selectedRunningMonth &&
        !/^\d{4}-(0[1-9]|1[0-2])$/.test(selectedRunningMonth)
    ) {
        throw new RechargeError("Invalid selected running month.");
    }
    let selectedMonths = null;

    if (body.selected_months !== undefined && body.selected_months !== null) {
        try {
            selectedMonths = Array.isArray(body.selected_months)
                ? body.selected_months
                : JSON.parse(String(body.selected_months));
        } catch {
            throw new RechargeError("Invalid selected months.");
        }

        if (
            !Array.isArray(selectedMonths) ||
            selectedMonths.length < 1 ||
            selectedMonths.length > 12 ||
            selectedMonths.some(month =>
                typeof month !== "string" ||
                !/^\d{4}-(0[1-9]|1[0-2])$/.test(month)
            ) ||
            new Set(selectedMonths).size !== selectedMonths.length
        ) {
            throw new RechargeError("Invalid selected months.");
        }

        selectedMonths = [...selectedMonths].sort();
    }

    let billAmount = null;

    if (body.bill_amount !== undefined && body.bill_amount !== null) {
        const rawBill = Number(body.bill_amount);

        if (
            !Number.isFinite(rawBill) ||
            rawBill <= 0 ||
            rawBill > 10000000
        ) {
            throw new RechargeError("Invalid bill amount.");
        }

        billAmount = roundMoney(rawBill);
    }

    const selectedDays = Number.parseInt(
        body.selected_days ?? 30,
        10
    );

    if (
        !Number.isInteger(selectedDays) ||
        selectedDays < 1 ||
        selectedDays > 31
    ) {
        throw new RechargeError("Invalid number of days.");
    }

    let method = String(
        body.payment_method || "Hand Cash"
    ).trim();

    if (method.toLowerCase() === "bkash") {
        method = "Bkash";
    }

    if (!PAYMENT_METHODS.includes(method)) {
        throw new RechargeError("Invalid payment method.");
    }

    const rawDiscount = Number(body.discount ?? 0);

    if (!Number.isFinite(rawDiscount) || rawDiscount < 0) {
        throw new RechargeError("Invalid discount amount.");
    }

    /* Due to collect now. Absent = whole due (old callers unchanged). */
    let dueAmount = null;

    if (body.due_amount !== undefined && body.due_amount !== null) {
        const rawDue = Number(String(body.due_amount).trim() === "" ? 0 : body.due_amount);

        if (!Number.isFinite(rawDue) || rawDue < 0) {
            throw new RechargeError("Invalid due amount.");
        }

        dueAmount = roundMoney(rawDue);
    }

    const comment = String(body.comment || "").trim();

    if (comment.length > 255) {
        throw new RechargeError(
            "Note cannot exceed 255 characters."
        );
    }

    return {
        billType,
        billingType,
        rechargeMonth,
        selectedRunningMonth,
        selectedMonths,
        billAmount,
        selectedDays,
        paymentMethod: method,
        discount: roundMoney(rawDiscount),
        dueAmount,
        comment
    };
}

/*
|--------------------------------------------------------------------------
| RECHARGE ONE CUSTOMER
|--------------------------------------------------------------------------
*/

async function rechargeCustomer({
    user,
    customerDbId,
    input,
    session = null,
    /*
     * Online gateway support (all optional - existing callers unchanged):
     *   dryRun         : calculate only, roll back, return the quote
     *   expectedAmount : abort if the real cash amount differs
     *   beforeCommit   : async (conn, result) run inside the same DB
     *                    transaction, right before COMMIT
     */
    dryRun = false,
    expectedAmount = null,
    beforeCommit = null,
    isBulkRecharge = false
}) {
    customerDbId = Number(customerDbId);

    if (
        !Number.isInteger(customerDbId) ||
        customerDbId <= 0
    ) {
        throw new RechargeError("No customer selected.");
    }

    const companyId = await resolveCompanyId(user);
    const userId = Number(user?.user_id || 0);
    const opts = normalizeInput(input);

    const conn = await db.getConnection();

    let result;

    try {
        await conn.beginTransaction();

        /*
         * Lock the customer row to avoid concurrent recharge updates.
         */
        const [rows] = await conn.query(
            `SELECT
                c.id,
                c.customer_id,
                c.name,
                c.phone,
                COALESCE(NULLIF(c.monthly_bill, 0), mp.price, 0) AS monthly_bill,
                c.balance,
                c.status,
                c.payment_status,
                c.promise_date,
                c.billing_cycle,
                c.pppoe_username,
                c.mikrotik_id,
                c.company_id
             FROM customers c
             LEFT JOIN mikrotik_packages mp
                ON mp.id = c.package_id
               AND mp.company_id = c.company_id
             WHERE c.id = ?
               AND c.company_id = ?
               AND c.deleted_at IS NULL
             LIMIT 1
             FOR UPDATE`,
            [customerDbId, companyId]
        );

        const customer = rows[0];

        if (!customer) {
            throw new RechargeError("Customer not found.");
        }

        const softwareId = String(
            customer.customer_id || ""
        ).trim();

        const currentBalance = Number(customer.balance || 0);
        const monthlyBill = Number(customer.monthly_bill || 0);
        const pppoe = String(
            customer.pppoe_username || ""
        ).trim();

        const mikrotikId = Number(customer.mikrotik_id || 0);

        if (
            !Number.isFinite(monthlyBill) ||
            monthlyBill <= 0
        ) {
            throw new RechargeError(
                "Customer monthly bill is not configured."
            );
        }

        if (!Number.isFinite(currentBalance)) {
            throw new RechargeError(
                "Customer balance is invalid."
            );
        }

        /*
         * Use a date-only value for billing calculations.
         */
        const now = new Date();
        const today = formatDate(now);
        const todayDate = parseDate(today);

        if (!todayDate) {
            throw new RechargeError(
                "Unable to determine today's date."
            );
        }

        /*
         * Balance convention:
         * Negative = due
         * Positive = advance credit
         */
        const previousDue = roundMoney(
            Math.max(0, -currentBalance)
        );

        /*
         * PARTIAL DUE PAYMENT
         * Only the entered due is collected. The rest stays as a minus
         * balance (still due) and can be collected later.
         */
        if (opts.billingType === "Daily" && opts.dueAmount !== null && opts.dueAmount > previousDue + 0.009) {
            throw new RechargeError(
                `Due amount cannot be more than the current due (৳${previousDue}).`
            );
        }

        let dueCollected = 0;
        let dueLeft = previousDue;

        if (opts.billingType === "Daily") {
            dueCollected = opts.dueAmount === null
                ? previousDue
                : roundMoney(Math.min(opts.dueAmount, previousDue));
            dueLeft = roundMoney(previousDue - dueCollected);
        }

        /*
         * Calculate the subscription charge.
         */
        let subscriptionAmount;

        if (opts.billingType === "Daily") {
            const daysThisMonth = daysInMonth(
                now.getFullYear(),
                now.getMonth() + 1
            );

            if (opts.selectedDays > daysThisMonth) {
                throw new RechargeError(
                    `Selected days cannot exceed ${daysThisMonth} days for the running month.`
                );
            }

            subscriptionAmount =
                (monthlyBill / daysThisMonth) *
                opts.selectedDays;
        } else {
            subscriptionAmount =
                monthlyBill * opts.rechargeMonth;
        }

        if (opts.billAmount !== null) {
            subscriptionAmount = opts.billAmount;
        }

        subscriptionAmount = roundMoney(subscriptionAmount);

        if (
            !Number.isFinite(subscriptionAmount) ||
            subscriptionAmount <= 0
        ) {
            throw new RechargeError(
                "Subscription amount must be greater than zero."
            );
        }

        /*
         * Discount applies to the subscription charge only.
         * It cannot reduce the previous due.
         */
        if (opts.discount >= subscriptionAmount) {
            throw new RechargeError(
                "Discount must be less than the subscription amount."
            );
        }

        subscriptionAmount = roundMoney(
            subscriptionAmount - opts.discount
        );

        /*
         * Total collected amount = discounted subscription + previous due.
         */
        const amount = roundMoney(
            subscriptionAmount + (opts.billingType === "Daily" ? dueCollected : 0)
        );

        if (!Number.isFinite(amount) || amount <= 0) {
            throw new RechargeError(
                "Recharge amount must be greater than zero."
            );
        }

        /*
         * Monthly Bill recharges apply the selected amount against the
         * negative balance first; any remainder is stored as wallet credit.
         * Daily recharge keeps its existing partial-due collection behavior.
         */
        /*
         * USE THE CUSTOMER'S BALANCE FIRST
         *
         * Positive balance = advance credit. It pays the subscription
         * charge before any cash is collected:
         *
         *   balance 500, bill 500  -> from balance 500, cash 0, balance 0
         *   balance 300, bill 500  -> from balance 300, cash 200
         *   balance 0,   bill 500  -> from balance 0,   cash 500
         *
         * (Old due is never paid from balance - credit and due never
         *  exist together.)
         */
        const credit = roundMoney(
            Math.max(0, currentBalance)
        );

        /*
         * MONTHLY RECHARGE = ONE MONTH BILLED, REST GOES TO BALANCE
         * Billing cycle moves only one month (Day Left never becomes 60/120).
         * Money paid for the other months is kept in the balance (wallet);
         * the auto job takes one month from it every month.
         */
        /*
         * The current month is already paid: this recharge is NOT a new bill.
         * All the money goes to the balance, billing cycle / Day Left stay
         * the same. The auto job takes the bill from the balance when the
         * promise date ends.
         */
        const paidFlag =
            String(customer.payment_status || "").toLowerCase() === "paid";

        /*
         * BILL type: a month that is already paid (balance covers it) cannot be
         * recharged again. It is possible again after the promise date ends
         * (the auto job renews it, month start makes the next month unpaid).
         *
         * ADVANCE type: only a deposit. Money goes to the balance, billing
         * cycle and Day Left never change.
         */
        const isDeposit = opts.billType === "Advance";

        const cycleDateNow = parseDate(dateString(customer.billing_cycle));
        const cycleCoversToday = !!cycleDateNow && cycleDateNow >= todayDate;
        const monthPicked = !!(opts.selectedMonths || opts.selectedRunningMonth);

        if (
            !isDeposit &&
            opts.billingType === "Monthly" &&
            paidFlag &&
            cycleCoversToday &&
            !monthPicked
        ) {
            throw new RechargeError(
                "This month is already paid. You can recharge again after the promise date ends, or use Bill Type: Advance to add balance."
            );
        }

        const alreadyPaid = isDeposit;
        const monthlyWalletMode = opts.billingType === "Monthly";

        /*
         * Monthly recharge money is applied to the running due balance first.
         * Any amount left after the due is cleared stays in the wallet.
         * It is NOT consumed immediately and does NOT extend billing dates.
         */
        const chargeNow = monthlyWalletMode
            ? 0
            : alreadyPaid
                ? 0
                : opts.billingType === "Monthly"
                    ? roundMoney(Math.min(subscriptionAmount, monthlyBill))
                    : subscriptionAmount;

        const fromBalance = monthlyWalletMode
            ? 0
            : roundMoney(Math.min(credit, chargeNow));

        let extraToWallet = monthlyWalletMode
            ? 0
            : (alreadyPaid ? 0 : roundMoney(subscriptionAmount - chargeNow));

        /*
         * Extra money the customer gives in advance. It is kept in the
         * wallet (balance) for the coming months.
         */
        const advanceRaw = Number(input && input.advance);

        const advance = roundMoney(
            Number.isFinite(advanceRaw)
                ? Math.min(Math.max(0, advanceRaw), 10000000)
                : 0
        );

        if (alreadyPaid && advance <= 0) {
            throw new RechargeError("Enter an advance amount greater than 0.");
        }

        /* Monthly Bill pays the selected months; Advance only deposits money. */
        const billCash = monthlyWalletMode
            ? (alreadyPaid ? 0 : subscriptionAmount)
            : roundMoney(chargeNow + dueCollected - fromBalance);

        const cashAmount = roundMoney(
            billCash + extraToWallet + advance
        );

        let monthlySettlement = null;

        if (monthlyWalletMode) {
            monthlySettlement = calculateMonthlySettlement(
                currentBalance,
                cashAmount,
                monthlyBill,
                false
            );
            dueCollected = monthlySettlement.dueCollected;
            dueLeft = monthlySettlement.dueLeft;
            extraToWallet = roundMoney(Math.max(0, cashAmount - dueCollected));
        }

        const noteParts = [];

        if (opts.comment) noteParts.push(opts.comment);
        if (fromBalance > 0) noteParts.push(`Paid from balance: ${money(fromBalance)}`);
        if (dueCollected > 0) noteParts.push(`Previous due settled: ${money(dueCollected)}`);
        if (alreadyPaid) noteParts.push("Advance deposit - kept in balance");
        else if (extraToWallet > 0) noteParts.push(`Extra months kept in balance: ${money(extraToWallet)}`);
        if (advance > 0) noteParts.push(`Advance kept: ${money(advance)}`);
        if (dueLeft > 0) noteParts.push(`Due left: ৳${money(dueLeft)}`);

        const paymentComment =
            noteParts.join(" | ").slice(0, 255);

        if (dryRun) {
            await conn.rollback();

            return {
                dry_run: true,
                customer_id: softwareId,
                database_customer_id: customerDbId,
                customer_name: customer.name || "",
                amount: cashAmount,
                subscription_amount: subscriptionAmount,
                previous_due: previousDue,
                due_collected: dueCollected,
                due_left: dueLeft,
                from_balance: fromBalance,
                extra_to_balance: extraToWallet,
                advance,
                bill_type: opts.billType,
                billing_type: opts.billingType,
                recharge_month: opts.rechargeMonth,
                selected_days: opts.selectedDays
            };
        }

        if (
            expectedAmount !== null &&
            expectedAmount !== undefined &&
            Math.abs(cashAmount - roundMoney(expectedAmount)) > 0.009
        ) {
            const mismatch = new RechargeError(
                "Customer due changed after the payment was created."
            );
            mismatch.code = "AMOUNT_CHANGED";
            mismatch.actualAmount = cashAmount;
            throw mismatch;
        }

        /*
         * WALLET RULE
         * balance = real money. The bill is taken from it; advance is added.
         *   0 balance, bill 500, paid 5000 (advance 4500)  -> balance 4500
         *   500 balance, bill 500, paid 0                  -> balance 0
         *   -200 (due), bill 500, paid 700                 -> balance 0
         */
        const newBalance = monthlyWalletMode
            ? monthlySettlement.balance
            : roundMoney(
                credit - fromBalance + extraToWallet + advance - dueLeft
            );

        /*
         * DATE-TO-DATE BILLING
         *
         * Preserve the old billing-cycle anchor even if it has expired.
         *
         * Example:
         *   Old billing_cycle = 2026-11-03
         *   Recharge          = 1 month
         *   New billing_cycle = 2026-12-03
         *
         * If the old date is absent or invalid, start from today.
         *
         * Promise Date is deliberately NOT used as the billing base.
         */
        const oldBillingCycle = dateString(
            customer.billing_cycle
        );

        const parsedOldCycle = parseDate(oldBillingCycle);

        const base = parsedOldCycle || todayDate;

        /*
         * Same month cannot be recharged twice: the popup sends the month it
         * was opened for. If the customer was recharged meanwhile, stop.
         */
        /* months already covered by the balance are skipped */
        const heldMonths =
            monthlyBill > 0
                ? Math.floor(Math.max(0, currentBalance) / monthlyBill)
                : 0;
        const dueMonthCount =
            monthlyBill > 0
                ? Math.ceil(previousDue / monthlyBill)
                : 0;

        const keyDate = rechargeMonthStart(
            firstUnpaidMonth(todayDate, customer),
            dueMonthCount,
            heldMonths
        );

        const baseMonthKey =
            `${keyDate.getFullYear()}-${String(keyDate.getMonth() + 1).padStart(2, "0")}`;

        if (
            opts.billingType === "Monthly" &&
            input &&
            input.base_month &&
            String(input.base_month) !== baseMonthKey
        ) {
            throw new RechargeError(
                "This month is already recharged. Reopen the form and select the next month."
            );
        }

        let selectedRunningMonthDate = null;

        if (opts.billingType === "Monthly" && opts.selectedMonths) {
            const baseIndex = keyDate.getFullYear() * 12 + keyDate.getMonth();

            const selectedIndexes = opts.selectedMonths.map(month => {
                const [year, monthNumber] = month.split("-").map(Number);
                return year * 12 + monthNumber - 1;
            });

            if (
                opts.selectedMonths.length !== opts.rechargeMonth ||
                selectedIndexes.some((index, position) =>
                    index !== baseIndex + position || index > baseIndex + 11
                )
            ) {
                throw new RechargeError("Selected months do not match the recharge months.");
            }

            const latestIndex = Math.max(...selectedIndexes);
            const latestYear = Math.floor(latestIndex / 12);
            const latestMonth = (latestIndex % 12) + 1;
            const latestKey = `${latestYear}-${String(latestMonth).padStart(2, "0")}`;

            if (opts.selectedRunningMonth !== latestKey) {
                throw new RechargeError("Running month does not match selected months.");
            }

            const selectedDay = Math.min(
                base.getDate(),
                daysInMonth(latestYear, latestMonth)
            );

            selectedRunningMonthDate = new Date(
                latestYear,
                latestMonth - 1,
                selectedDay
            );
        } else if (opts.billingType === "Monthly" && opts.selectedRunningMonth) {
            const parts = opts.selectedRunningMonth.split("-").map(Number);
            const selectedYear = parts[0];
            const selectedMonth = parts[1];

            const selectedIndex = selectedYear * 12 + selectedMonth - 1;
            const baseIndex = keyDate.getFullYear() * 12 + keyDate.getMonth();
            const monthOffset = selectedIndex - baseIndex;

            if (
                monthOffset < 0 ||
                monthOffset > 11 ||
                opts.rechargeMonth !== monthOffset + 1
            ) {
                throw new RechargeError("Selected month does not match the recharge months.");
            }

            const selectedDay = Math.min(
                base.getDate(),
                daysInMonth(selectedYear, selectedMonth)
            );

            selectedRunningMonthDate = new Date(
                selectedYear,
                selectedMonth - 1,
                selectedDay
            );
        }

        const currentMonthSelected = isCurrentMonthSelected(
            todayDate,
            keyDate,
            selectedRunningMonthDate
        );

        if (monthlySettlement) {
            monthlySettlement.paid =
                monthlyBill > 0 &&
                (
                    monthlySettlement.balance >= monthlyBill ||
                    (currentMonthSelected && monthlySettlement.balance >= 0)
                );
        }

        const next = isBulkRecharge
            ? (
                opts.billingType === "Daily"
                    ? addDays(base, opts.selectedDays)
                    : (
                        selectedRunningMonthDate ||
                        addMonthsClamped(base, 1)
                    )
            )
            : (
                opts.billingType === "Daily"
                    ? dailyRechargeEndDate(todayDate, customer.billing_cycle, opts.selectedDays)
                    : addMonthsClamped(
                        selectedRunningMonthDate || base,
                        selectedRunningMonthDate ? 1 : opts.rechargeMonth
                    )
            );

        /* keep the time of day of the billing cycle (e.g. 12:19 PM) */
        const cycleTime = timePartOf(customer.billing_cycle);

        const nextCycleText =
            cycleTime && cycleTime !== "00:00:00"
                ? `${formatDate(next)} ${cycleTime}`
                : formatDate(next);

        const advanceMonthlyCycle = shouldAdvanceMonthlyCycleAfterSettlement({
            isDeposit,
            billingType: opts.billingType,
            previousDue,
            dueLeft,
            currentMonthSelected
        });

        const newBillingCycle = (alreadyPaid || (monthlyWalletMode && !advanceMonthlyCycle))
            ? (customer.billing_cycle ?? formatDate(base))
            : nextCycleText;

        /*
         * Preserve the existing promise_date exactly as stored.
         * It is not changed by this recharge.
         */
        const existingPromiseDate =
            customer.promise_date ?? null;
        const newPromiseDate = monthlyWalletMode
            ? monthlyRechargePromiseDate({
                advanceMonthlyCycle,
                existingPromiseDate,
                newBillingCycle,
                isDeposit
            })
            : (alreadyPaid ? existingPromiseDate : newBillingCycle);
        const activation = (monthlyWalletMode && !isDeposit)
            ? await firstActivation(conn, {
                customerId: customerDbId,
                status: customer.status,
                balance: newBalance,
                monthlyBill,
                billingCycle: customer.billing_cycle
            })
            : null;

        const finalBalance = activation ? activation.balance : newBalance;
        const finalCycle = activation ? activation.until : newBillingCycle;
        const finalPromise = activation ? activation.until : newPromiseDate;

        /*
         * Insert payment record with balance/status snapshots.
         */
        const [pay] = await conn.query(
            `INSERT INTO payments
                (
                    company_id,
                    customer_id,
                    amount,
                    payment_method,
                    payment_date,
                    billing_month,
                    billing_year,
                    months_paid,
                    is_advance,
                    comments,
                    created_by,
                    balance_before,
                    balance_after,
                    billing_cycle_before,
                    promise_date_before,
                    status_before,
                    payment_status_before
                )
             VALUES (
                    ?, ?, ?, ?, NOW(),
                    ?, ?, ?, ?, ?, ?,
                    ?, ?, ?, ?, ?, ?
             )`,
            [
                companyId,
                customerDbId,
                cashAmount,
                opts.paymentMethod,
                (monthlyWalletMode
                    ? (selectedRunningMonthDate || todayDate)
                    : (alreadyPaid ? base : next)).getMonth() + 1,
                (monthlyWalletMode
                    ? (selectedRunningMonthDate || todayDate)
                    : (alreadyPaid ? base : next)).getFullYear(),
                opts.billingType === "Monthly"
                    ? opts.rechargeMonth
                    : 0,
                opts.billType === "Advance" ? 1 : 0,
                paymentComment,
                userId,

                // State before recharge
                roundMoney(currentBalance),
                // State after recharge
                finalBalance,
                customer.billing_cycle ?? null,
                customer.promise_date ?? null,
                customer.status ?? null,
                customer.payment_status ?? null
            ]
        );


        /*
         * Update billing/payment fields.
         * Monthly Bill and Advance preserve billing_cycle and promise_date.
         * Daily Bill retains its existing date-extension behavior.
         */
        await conn.query(
            `UPDATE customers
             SET balance = ?,
                 monthly_bill = ?,
                 status = 'Active',
                 payment_status = ?,
                 billing_cycle = ?,
                 promise_date = ?
             WHERE id = ?
               AND company_id = ?
             LIMIT 1`,
            [
                finalBalance,
                monthlyBill,
                /* Expired customers become paid on recharge; others retain status until promise-date deduction. */
                monthlyWalletMode
                    ? (alreadyPaid
                        ? monthlyRechargePaymentStatus(customer.status, customer.payment_status)
                        : (monthlySettlement && monthlySettlement.paid ? "paid" : "unpaid"))
                    : newBalance < 0
                        ? "unpaid"
                        : alreadyPaid
                            ? (
                                (monthlyBill > 0 && newBalance >= monthlyBill) || previousDue > 0
                                    ? "paid"
                                    : (customer.payment_status || "unpaid")
                            )
                            : "paid",
                activation
                    ? activation.until
                    : ((monthlyWalletMode && !advanceMonthlyCycle) || alreadyPaid) ? customer.billing_cycle : newBillingCycle,
                finalPromise,
                customerDbId,
                companyId
            ]
        );

        /*
         * Activity log.
         * Logging failure must not cancel a valid recharge.
         */
        const description =
            `Customer recharge: ${customer.name || ""}` +
            ` | Customer ID: ${softwareId}` +
            ` | Subscription: ৳${money(subscriptionAmount)}` +
            ` | Previous Due: ৳${money(previousDue)}` +
            ` | Due Collected: ৳${money(dueCollected)}` +
            ` | Due Left: ৳${money(dueLeft)}` +
            ` | Total Paid: ৳${money(cashAmount)}` +
            ` | From Balance: ৳${money(fromBalance)}` +
            ` | Advance: ৳${money(advance)}` +
            ` | Extra To Balance: ৳${money(extraToWallet)}` +
            ` | Method: ${opts.paymentMethod}` +
            ` | Billing Type: ${opts.billingType}` +
            ` | Months: ${opts.rechargeMonth}` +
            ` | Days: ${opts.selectedDays}` +
            ` | Bill Type: ${opts.billType}` +
            ` | Discount: ৳${money(opts.discount)}` +
            ` | Billing Cycle: ${finalCycle}`;

        try {
            await conn.query(
                `INSERT INTO activity_logs
                    (
                        user_id,
                        company_id,
                        customer_id,
                        action,
                        description,
                        module,
                        created_at
                    )
                 VALUES (?, ?, ?, ?, ?, ?, NOW())`,
                [
                    userId,
                    companyId,
                    customerDbId,
                    "recharge",
                    description.slice(0, 500),
                    "customers"
                ]
            );
        } catch (logError) {
            console.error(
                "Recharge activity log warning:",
                logError.message
            );
        }

        if (typeof beforeCommit === "function") {
            await beforeCommit(conn, {
                payment_id: pay.insertId,
                amount: cashAmount
            });
        }

        await conn.commit();

        // Notify only after the billing transaction commits; push failures never affect recharge.
        if (typeof beforeCommit !== "function") {
            try {
                const customerNotifications = require("../notifications/customerNotification.service");
                await customerNotifications.sendToCustomer({
                    companyId, customerPk: customerDbId, type: "recharge",
                    title: "রিচার্জ সফল হয়েছে",
                    body: `${customer.name || "গ্রাহক"}, আপনার ${money(cashAmount)} টাকা রিচার্জ সফলভাবে সম্পন্ন হয়েছে।`,
                    data: { route: "payments", payment_id: String(pay.insertId) },
                    dedupeKey: `recharge:${pay.insertId}`
                });
            } catch (notificationError) {
                console.error("[customer-notifications] recharge:", notificationError.message);
            }
        }

        result = {
            customer_id: softwareId,
            database_customer_id: customerDbId,
            payment_id: pay.insertId,
            subscription_amount: subscriptionAmount,
            previous_due: previousDue,
            due_collected: dueCollected,
            due_left: dueLeft,
            amount: cashAmount,
            from_balance: fromBalance,
            extra_to_balance: extraToWallet,
            advance,
            total_payable: monthlyWalletMode ? cashAmount : amount,
            balance: finalBalance,
            promise_date: finalPromise,
            billing_cycle: finalCycle,
            billing_type: opts.billingType,
            recharge_month: opts.rechargeMonth,
            selected_days: opts.selectedDays,
            mikrotik_ok: true,
            _pppoe: pppoe,
            _mikrotikId: mikrotikId,
            _wasInactive: String(customer.status || "").toLowerCase() !== "active"
        };
    } catch (error) {
        try {
            await conn.rollback();
        } catch (_) {
            // Preserve the original error.
        }

        throw error;
    } finally {
        conn.release();
    }

    /*
     * Restore PPPoE only after the payment transaction commits.
     *
     * A MikroTik error does not undo the committed payment.
     */
    const ownSession = !session;
    const sess = session || ppp.createSession({ companyId });

    try {
        if (result._mikrotikId > 0 && result._pppoe) {
            const api = await sess.api(result._mikrotikId);

            const secret = await ppp.findSecret(
                api,
                result._pppoe
            );

            if (!secret) {
                throw new Error(
                    `PPPoE customer not found on MikroTik: ${result._pppoe}`
                );
            }

            await ppp.restoreCustomer(api, {
                secret,
                routerId: result._mikrotikId,
                customerId: customerDbId,
                forceKick: !!result._wasInactive
            });
        }
    } catch (error) {
        console.error(
            `Recharge MikroTik warning [${customerDbId}]:`,
            error.message
        );

        result.mikrotik_ok = false;
        result.mikrotik_error = error.message;
    } finally {
        if (ownSession) {
            await sess.closeAll();
        }
    }

    delete result._pppoe;
    delete result._mikrotikId;
    delete result._wasInactive;

    return result;
}

/*
|--------------------------------------------------------------------------
| BULK RECHARGE
|--------------------------------------------------------------------------
*/

async function bulkRecharge({ user, ids, input }) {
    const clean = [...new Set(
        (ids || [])
            .map(Number)
            .filter(
                n => Number.isInteger(n) && n > 0
            )
    )];

    if (!clean.length) {
        throw new RechargeError(
            "Please select at least one customer."
        );
    }

    normalizeInput(input);

    const companyId = await resolveCompanyId(user);
    const session = ppp.createSession({ companyId });
    const results = [];

    try {
        for (const id of clean) {
            try {
                const rechargeResult = await rechargeCustomer({
                    user,
                    customerDbId: id,
                    input,
                    session,
                    isBulkRecharge: true
                });

                results.push({
                    id,
                    success: true,
                    ...rechargeResult
                });
            } catch (error) {
                results.push({
                    id,
                    success: false,
                    message: error.message
                });
            }
        }
    } finally {
        await session.closeAll();
    }

    const successCount = results.filter(
        item => item.success
    ).length;

    const mikrotikIssues = results.filter(
        item => item.success && !item.mikrotik_ok
    ).length;

    return {
        total: results.length,
        success: successCount,
        failed: results.length - successCount,
        mikrotik_issues: mikrotikIssues,
        results
    };
}

/*
|--------------------------------------------------------------------------
| BULK FORM OPTIONS
|--------------------------------------------------------------------------
| Kept separate so the Single Recharge form remains unchanged.
|--------------------------------------------------------------------------
*/

function optionsHtml() {
    const months = Array.from(
        { length: 12 },
        (_, index) => index + 1
    )
        .map(month =>
            `<option value="${month}">${month} month${month > 1 ? "s" : ""}</option>`
        )
        .join("");

    const days = Array.from(
        { length: 31 },
        (_, index) => index + 1
    )
        .map(day =>
            `<option value="${day}">${day} day${day > 1 ? "s" : ""}</option>`
        )
        .join("");

    return `
<div class="row g-2">
    <div class="col-6">
        <label class="form-label small text-muted mb-1">Bill Type</label>
        <select name="bill_type" class="form-select form-select-sm">
            <option value="Bill" selected>Bill</option>
            <option value="Advance">Advance</option>
        </select>
    </div>

    <div class="col-6">
        <label class="form-label small text-muted mb-1">Billing Type</label>
        <select name="billing_type" class="form-select form-select-sm">
            <option value="Monthly" selected>Monthly</option>
            <option value="Daily">Daily</option>
        </select>
    </div>

    <div class="col-6">
        <label class="form-label small text-muted mb-1">Months (Monthly)</label>
        <select name="recharge_month" class="form-select form-select-sm">
            ${months}
        </select>
    </div>

    <div class="col-6">
        <label class="form-label small text-muted mb-1">Days (Daily)</label>
        <select name="selected_days" class="form-select form-select-sm">
            ${days}
        </select>
    </div>

    <div class="col-6">
        <label class="form-label small text-muted mb-1">Payment Method</label>
        <select name="payment_method" class="form-select form-select-sm">
            <option value="Hand Cash" selected>Hand Cash</option>
            <option value="Bkash">bKash</option>
            <option value="Nagad">Nagad</option>
            <option value="Bank">Bank</option>
        </select>
    </div>

    <div class="col-6">
        <label class="form-label small text-muted mb-1">Discount (৳)</label>
        <input type="number"
               name="discount"
               min="0"
               step="0.01"
               value="0"
               class="form-control form-control-sm">
    </div>

    <div class="col-12">
        <label class="form-label small text-muted mb-1">Note</label>
        <input type="text"
               name="comment"
               maxlength="255"
               class="form-control form-control-sm"
               placeholder="Optional">
    </div>
</div>

<div class="form-text mt-2">
    The server calculates the amount from the customer's monthly bill.
</div>`;
}

/*
|--------------------------------------------------------------------------
| SINGLE RECHARGE MODAL
|--------------------------------------------------------------------------
*/

async function rechargeFragment({ user, id }) {
    const companyId = await resolveCompanyId(user);
    const customerId = Number(id);

    if (!Number.isInteger(customerId) || customerId <= 0) {
        throw new RechargeError("Invalid customer.");
    }

    const [rows] = await db.query(
        `SELECT
            c.id,
            c.customer_id,
            c.name,
            c.phone,
            c.pppoe_username,
            COALESCE(NULLIF(c.monthly_bill, 0), mp.price, 0) AS monthly_bill,
            c.billing_cycle,
            c.payment_status,
            c.promise_date,
            c.status,
            c.balance
         FROM customers c
         LEFT JOIN mikrotik_packages mp
            ON mp.id = c.package_id
           AND mp.company_id = c.company_id
         WHERE c.id = ?
           AND c.company_id = ?
           AND c.deleted_at IS NULL
         LIMIT 1`,
        [customerId, companyId]
    );

    const customer = rows[0];

    if (!customer) {
        throw new RechargeError("Customer not found.");
    }

    const monthlyBill = Number(customer.monthly_bill || 0);
    const balance = Number(customer.balance || 0);
    const previousDue = Math.max(0, -balance);

    const months = Array.from(
        { length: 12 },
        (_, index) => index + 1
    )
        .map(month =>
            `<option value="${month}" ${month === 1 ? "selected" : ""}>${month} ${month === 1 ? "Month" : "Months"}</option>`
        )
        .join("");

    const days = Array.from(
        { length: 31 },
        (_, index) => index + 1
    )
        .map(day =>
            `<option value="${day}" ${day === 30 ? "selected" : ""}>${day} ${day === 1 ? "Day" : "Days"}</option>`
        )
        .join("");

    const MONTH_NAMES = [
        "January", "February", "March", "April", "May", "June",
        "July", "August", "September", "October", "November", "December"
    ];

    /*
     * The first month that can be recharged = month of the customer's
     * current billing_cycle (months before it are already paid).
     * Months can only be chosen from there onwards, in order.
     */
    const todayText = formatDate(new Date());
    const todayDate = parseDate(todayText) || new Date();
    const baseDate =
        parseDate(dateString(customer.billing_cycle)) ||
        todayDate;

    const heldMonths =
        monthlyBill > 0
            ? Math.floor(Math.max(0, Number(customer.balance) || 0) / monthlyBill)
            : 0;

    const dueMonthCount = monthlyBill > 0
        ? Math.ceil(Math.max(0, previousDue) / monthlyBill)
        : 0;

    const baseKeyDate = rechargeMonthStart(
        firstUnpaidMonth(todayDate, customer),
        dueMonthCount,
        heldMonths
    );
    const baseYear = baseKeyDate.getFullYear();
    const baseMonth = baseKeyDate.getMonth();

    const baseMonthKey =
        `${baseKeyDate.getFullYear()}-${String(baseKeyDate.getMonth() + 1).padStart(2, "0")}`;

    const monthChoices = Array.from({ length: 12 }, (_, index) => {
        const d = new Date(baseYear, baseMonth + index, 1);
        const label = MONTH_NAMES[d.getMonth()] +
            (d.getFullYear() !== baseKeyDate.getFullYear() ? " " + d.getFullYear() : "");
        return label;
    });

    const monthChoiceKeys = Array.from({ length: 12 }, (_, index) => {
        const d = new Date(baseYear, baseMonth + index, 1);
        return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
    });
    const currentMonthName = monthChoices[0];

    const defaultSelectedCount = Math.min(
        12,
        Math.max(1, dueMonthCount)
    );

    const defaultSelectedMonthKeys = monthChoiceKeys.slice(0, defaultSelectedCount);

    const defaultSelectedChips = defaultSelectedMonthKeys.map(key => {
        const index = monthChoiceKeys.indexOf(key);
        const name = monthChoices[index];
        return `<span class="nf-chip" data-name="${escapeHtml(name)}" data-month-key="${key}">${escapeHtml(name)}<b class="nf-chip-x">&times;</b></span>`;
    }).join("");

    const credit = Math.max(0, Number(balance) || 0);
    const balanceClass = balance < 0 ? "nf-rc-neg" : "nf-rc-pos";

    return `
<style>
.nf-chips { position: relative; }
.nf-chips-box { display: flex; align-items: center; gap: 6px; min-height: 36px; padding: 3px 8px; border: 1px solid #ced4da; border-radius: 4px; background: #fff; cursor: pointer; }
.nf-chips-box:focus { border-color: #86b7fe; outline: 0; box-shadow: 0 0 0 .2rem rgba(13,110,253,.15); }
.nf-chips-list { flex: 1; display: flex; flex-wrap: wrap; gap: 4px; }
.nf-chip { display: inline-flex; align-items: center; gap: 6px; background: #e4e4e4; border: 1px solid #aaa; border-radius: 3px; padding: 1px 6px; font-size: 12px; color: #333; }
.nf-chip-x { font-weight: 700; cursor: pointer; color: #888; }
.nf-chip-x:hover { color: #000; }
.nf-chips-clear { color: #999; font-size: 18px; line-height: 1; padding: 0 6px; cursor: pointer; }
.nf-chips-caret { color: #888; font-size: 11px; padding: 0 6px 0 10px; border-left: 1px solid #ddd; }
.nf-chips-menu { display: none; position: absolute; left: 0; right: 0; top: 100%; z-index: 30; max-height: 190px; overflow-y: auto; background: #fff; border: 1px solid #ced4da; border-radius: 4px; box-shadow: 0 6px 16px rgba(0,0,0,.12); }
.nf-chips-menu.open { display: block; }
.nf-chips-item { padding: 6px 10px; font-size: 13px; cursor: pointer; }
.nf-chips-item:hover { background: #e8f0fe; }
.nf-chips-item.picked { display: none; }
</style>
<form action="/api/customers/recharge"
      method="POST"
      class="customer-ajax-form netfee-recharge-form nf-rc"
      data-monthly-bill="${monthlyBill}"
      data-previous-due="${previousDue}"
      data-credit="${credit}"
      data-paid="${String(customer.payment_status || "").toLowerCase() === "paid" ? 1 : 0}">

    <input type="hidden"
           name="customer_id"
           value="${Number(customer.id)}">

    <table class="table table-bordered table-sm align-middle nf-rc-info">
        <tbody>
            <tr>
                <td class="nf-rc-k">ID</td>
                <td class="nf-rc-v">${escapeHtml(customer.customer_id)}</td>
                <td class="nf-rc-k">PPPoE</td>
                <td class="nf-rc-v">${escapeHtml(customer.pppoe_username || "-")}</td>
            </tr>
            <tr>
                <td class="nf-rc-k">Name</td>
                <td class="nf-rc-v">${escapeHtml(customer.name || "-")}</td>
                <td class="nf-rc-k">Mobile</td>
                <td class="nf-rc-v nf-rc-blue">${escapeHtml(customer.phone || "-")}</td>
            </tr>
            <tr>
                <td class="nf-rc-k">Monthly</td>
                <td class="nf-rc-v nf-rc-blue">${Number(monthlyBill)}</td>
                <td class="nf-rc-k">Balance</td>
                <td class="nf-rc-v ${balanceClass}">${Number(balance)}</td>
            </tr>
        </tbody>
    </table>

    <div class="nf-rc-total">
        ${escapeHtml(customer.name || "Customer")} Total Amount
        <strong data-recharge-total>৳${money(monthlyBill * defaultSelectedCount)}</strong>
    </div>

    <div class="nf-rc-grid">

        <div>
            <label class="nf-rc-lbl">Bill Type <span>*</span></label>
            <select name="bill_type" class="form-select" required>
                <option value="Bill" selected>Bill</option>
                <option value="Advance">Advance</option>
            </select>
        </div>

        <div>
            <label class="nf-rc-lbl">Billing Type <span>*</span></label>
            <select name="billing_type"
                    class="form-select"
                    data-recharge-billing-type
                    required>
                <option value="Monthly" selected>Monthly</option>
                <option value="Daily">Daily</option>
            </select>
        </div>

        <div>
            <label class="nf-rc-lbl">Bill</label>
            <input type="number"
                   name="bill_amount"
                   class="form-control"
                   min="0.01"
                   step="0.01"
                   value="${roundMoney(monthlyBill * defaultSelectedCount)}"
                   data-recharge-subtotal-input>
        </div>

        <div>
            <label class="nf-rc-lbl">Previous Due</label>
            <div class="form-control bg-light">৳${money(previousDue)}</div>
            <input type="hidden"
                   name="due_amount"
                   value="0"
                   data-recharge-due>
            <small class="text-muted">Selected month payments will clear this due first. Any extra stays in wallet.</small>
        </div>

        <div>
            <label class="nf-rc-lbl">Medium <span>*</span></label>
            <select name="payment_method" class="form-select" required>
                <option value="Hand Cash" selected>Hand Cash</option>
                <option value="Bkash">bKash</option>
                <option value="Nagad">Nagad</option>
                <option value="Bank">Bank</option>
            </select>
        </div>

        <div></div>

        

        <div class="nf-rc-wide" data-recharge-month-wrap>
            <label class="nf-rc-lbl">Select Month</label>
            <div class="nf-chips" data-nf-chips>
                <div class="nf-chips-box" tabindex="0">
                    <span class="nf-chips-list">
                        ${defaultSelectedChips}
                    </span>
                    <span class="nf-chips-clear" title="Clear">&times;</span>
                    <span class="nf-chips-caret"><i class="fa fa-chevron-down"></i></span>
                </div>
                <div class="nf-chips-menu">
                    ${monthChoices.map((name, index) => `<div class="nf-chips-item" data-name="${name}" data-month-key="${monthChoiceKeys[index]}">${name}</div>`).join("")}
                </div>
            </div>
            <input type="hidden" name="base_month" value="${baseMonthKey}">
            <input type="hidden" name="selected_months" value="${escapeHtml(JSON.stringify(defaultSelectedMonthKeys))}" data-selected-months>
            <input type="hidden" name="selected_running_month" value="${defaultSelectedMonthKeys[defaultSelectedMonthKeys.length - 1]}" data-selected-running-month>
            <div class="small text-muted mt-1" data-running-month-label>Running Month: ${escapeHtml(monthChoices[defaultSelectedCount - 1])}</div>
            <select name="recharge_month"
                    class="d-none"
                    data-recharge-month>
                ${months}
            </select>
        </div>

        <div class="nf-rc-wide d-none" data-recharge-day-wrap>
            <label class="nf-rc-lbl">Select Days</label>
            <select name="selected_days"
                    class="form-select"
                    data-recharge-days
                    disabled>
                ${days}
            </select>
        </div>

        <div>
            <label class="nf-rc-lbl">Discount</label>
            <input type="number"
                   name="discount"
                   class="form-control"
                   min="0"
                   step="0.01"
                   value="0"
                   data-recharge-discount>
        </div>
        <div>
            <label class="nf-rc-lbl">Advance (optional)</label>
            <input type="number"
                   name="advance"
                   class="form-control"
                   min="0"
                   step="0.01"
                   value="0"
                   data-recharge-advance>
        </div>

        <div class="nf-rc-note-toggle">
            <label>
                <input type="checkbox"
                       onchange="this.closest('form').querySelector('.nf-rc-note').classList.toggle('d-none', !this.checked)">
                Note And Date
            </label>
        </div>

        <div class="nf-rc-wide nf-rc-note d-none">
            <input type="text"
                   name="comment"
                   maxlength="255"
                   class="form-control"
                   placeholder="Optional note">
        </div>
    </div>

    <!-- values the page script updates; kept for compatibility -->
    <div class="d-none">
        <span data-recharge-subtotal>৳${money(monthlyBill)}</span>
        <span data-recharge-discount-label>৳0</span>
    </div>

    <div class="nf-rc-pay">
        <button type="submit" class="btn nf-rc-paybtn">
            Pay <i class="fa-regular fa-money-bill-1 ms-1"></i>
        </button>
    </div>
</form>`;
}

/*
|--------------------------------------------------------------------------
| BULK RECHARGE MODAL
|--------------------------------------------------------------------------
*/

async function bulkRechargeFragment({ user, ids }) {
    const clean = [...new Set(
        (ids || [])
            .map(Number)
            .filter(
                id => Number.isInteger(id) && id > 0
            )
    )];

    if (!clean.length) {
        throw new RechargeError("No customers selected.");
    }

    const companyId = await resolveCompanyId(user);

    const [rows] = await db.query(
        `SELECT
            COUNT(*) AS total,
            COALESCE(SUM(monthly_bill), 0) AS bill
         FROM customers
         WHERE id IN (?)
           AND company_id = ?
           AND deleted_at IS NULL`,
        [clean, companyId]
    );

    const summary = rows[0] || {
        total: 0,
        bill: 0
    };

    return `
<form action="/api/customers/bulk-recharge"
      method="POST"
      class="customer-ajax-form">

    <input type="hidden"
           name="ids"
           value="${clean.join(",")}">

    <div class="border rounded p-2 mb-3 small">
        <strong>${Number(summary.total || 0)}</strong> customer(s) selected
        · Total monthly bill ৳${money(summary.bill)}
    </div>

    ${optionsHtml()}

    <div class="text-end mt-3">
        <button type="submit" class="btn btn-primary btn-sm">
            Recharge All
        </button>
    </div>
</form>`;
}

/*
|--------------------------------------------------------------------------
| EXPORTS
|--------------------------------------------------------------------------
*/

module.exports = {
    RechargeError,
    normalizeInput,
    rechargeCustomer,
    bulkRecharge,
    rechargeFragment,
    bulkRechargeFragment,

    _test: {
        addMonths,
        addMonthsClamped,
        rechargeMonthStart,
        firstUnpaidMonth,
        addDays,
        dailyRechargeEndDate,
        daysInMonth,
        formatDate,
        dateString,
        parseDate,
        calculateMonthlySettlement,
        shouldAdvanceMonthlyCycleAfterSettlement,
        monthlyRechargePromiseDate,
        monthlyRechargePaymentStatus,
        monthInRange,
        isCurrentMonthSelected
    }
};
