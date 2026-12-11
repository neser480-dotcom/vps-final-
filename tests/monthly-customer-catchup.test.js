"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { parseArgs, validateManifest } = require("../scripts/catchup-monthly-auto-off");
const monthStart = require("../services/customers/customer-month-start.service");

test("catch-up manifest binds every charge to one company and period", () => {
    const rows = validateManifest([
        { customer_id: 51, amount: 500, expected_balance: 0 },
        { customer_id: 54, amount: "300.00", expected_balance: "-100" }
    ], 33, "2026-12");
    assert.deepEqual(rows[0], {
        customer_id: 51, amount: "500.00", expected_balance: "0.00",
        company_id: 33, period: "2026-12"
    });
    assert.equal(rows[1].company_id, 33);
    assert.equal(rows[1].period, "2026-12");
});

test("catch-up manifest rejects duplicate customer IDs", () => {
    assert.throws(() => validateManifest([
        { customer_id: 51, amount: 500, expected_balance: 0 },
        { customer_id: 51, amount: 500, expected_balance: 0 }
    ], 33, "2026-12"), /Duplicate customer_id/);
});

test("catch-up manifest rejects invalid or non-positive charges", () => {
    assert.throws(() => validateManifest([
        { customer_id: 51, amount: 0, expected_balance: 0 }
    ], 33, "2026-12"), /Invalid amount/);
});

test("catch-up arguments are parsed without accepting implicit apply", () => {
    const args = parseArgs(["--company=33", "--period=2026-12", "--manifest=/tmp/review.json"]);
    assert.equal(args.company, "33");
    assert.equal(args.period, "2026-12");
    assert.equal(args.apply, undefined);
});

test("month start only deducts an Auto Connection OFF bill backed by its period ledger row", () => {
    const sql = monthStart._test.monthlyAutoOffBalanceSetSql("auto_connection", "2026-12");
    assert.ok(sql.includes("COALESCE(`auto_connection`, 1) = 0"));
    assert.match(sql, /monthly_customer_billing_charges/);
    assert.match(sql, /charge\.company_id = customers\.company_id/);
    assert.match(sql, /charge\.customer_id = customers\.id/);
    assert.match(sql, /charge\.period = '2026-12'/);
    assert.match(sql, /charge\.source <> 'catchup_reversed'/);
    assert.equal(monthStart._test.monthlyAutoOffBalanceSetSql("auto_connection", "bad-period"), "");
});


test("catch-up source writes a real newline to manifests and evaluates payment status before debiting balance", () => {
    const fs = require("node:fs");
    const source = fs.readFileSync(require.resolve("../scripts/catchup-monthly-auto-off"), "utf8");
    assert.match(source, /JSON\.stringify\(safeManifest, null, 2\) \+ "\\n"/);
    assert.match(source, /SET payment_status = CASE WHEN COALESCE\(balance, 0\) >= \? THEN 'paid' ELSE 'unpaid' END,\s+balance = COALESCE\(balance, 0\) - \?/);
});

test("catch-up excludes customers whose valid payment is allocated to the target billing month", () => {
    const fs = require("node:fs");
    const source = fs.readFileSync(require.resolve("../scripts/catchup-monthly-auto-off"), "utf8");
    assert.match(source, /REVIEW_PERIOD_ALREADY_PAID/);
    assert.match(source, /billing_month = \$\{Number\(period\.slice\(5, 7\)\)\}/);
    assert.match(source, /billing_year = \$\{Number\(period\.slice\(0, 4\)\)\}/);
    assert.match(source, /if \(Number\(periodPayment\.period_payment_total\) >= Number\(customer\.monthly_bill\)\) continue/);
});
