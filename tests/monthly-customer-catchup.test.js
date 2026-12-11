"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { parseArgs, validateManifest } = require("../scripts/catchup-monthly-auto-off");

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
