"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const { _test } = require("../services/customers/customer-recharge.service");

test("three unpaid months including December start at October", () => {
    const start = _test.rechargeMonthStart(new Date(2026, 11, 1), 3, 0);
    assert.equal(start.getFullYear(), 2026);
    assert.equal(start.getMonth(), 9);
});

test("two unpaid months including December start at November", () => {
    const start = _test.rechargeMonthStart(new Date(2026, 11, 1), 2, 0);
    assert.equal(start.getFullYear(), 2026);
    assert.equal(start.getMonth(), 10);
});

test("one unpaid month in December starts at December", () => {
    const start = _test.rechargeMonthStart(new Date(2026, 11, 1), 1, 0);
    assert.equal(start.getFullYear(), 2026);
    assert.equal(start.getMonth(), 11);
});

test("four unpaid months in December start at September", () => {
    const start = _test.rechargeMonthStart(new Date(2026, 11, 1), 4, 0);
    assert.equal(start.getFullYear(), 2026);
    assert.equal(start.getMonth(), 8);
});

test("no arrears starts at the current month", () => {
    const start = _test.rechargeMonthStart(new Date(2026, 11, 1), 0, 0);
    assert.equal(start.getFullYear(), 2026);
    assert.equal(start.getMonth(), 11);
});

test("one prepaid wallet month skips the current month", () => {
    const start = _test.rechargeMonthStart(new Date(2026, 11, 1), 0, 1);
    assert.equal(start.getFullYear(), 2027);
    assert.equal(start.getMonth(), 0);
});

test("one of three arrears months leaves the remaining two unpaid", () => {
    const result = _test.calculateMonthlySettlement(-1500, 500, 500);
    assert.equal(result.balance, -1000);
    assert.equal(result.dueCollected, 500);
    assert.equal(result.dueLeft, 1000);
    assert.equal(result.paid, false);
});

test("paying October through December marks December paid with zero wallet", () => {
    const result = _test.calculateMonthlySettlement(-1500, 1500, 500, true);
    assert.equal(result.balance, 0);
    assert.equal(result.dueLeft, 0);
    assert.equal(result.paid, true);
});

test("paying October and November only leaves December unpaid", () => {
    const result = _test.calculateMonthlySettlement(-1500, 1000, 500, false);
    assert.equal(result.balance, -500);
    assert.equal(result.dueLeft, 500);
    assert.equal(result.paid, false);
});

test("extra month payment clears arrears and reserves the next month in wallet", () => {
    const result = _test.calculateMonthlySettlement(-1500, 2000, 500, true);
    assert.equal(result.balance, 500);
    assert.equal(result.dueLeft, 0);
    assert.equal(result.walletBalance, 500);
    assert.equal(result.paid, true);
});

test("advance money reduces arrears first and then becomes wallet credit", () => {
    const result = _test.calculateMonthlySettlement(-200, 700, 500);
    assert.equal(result.balance, 500);
    assert.equal(result.dueCollected, 200);
    assert.equal(result.dueLeft, 0);
    assert.equal(result.paid, true);
});

test("current month is included when selected range continues into next month", () => {
    const start = new Date(2026, 9, 1);
    const end = new Date(2027, 0, 1);
    assert.equal(_test.monthInRange(new Date(2026, 11, 1), start, end), true);
});

test("current month is not included when only earlier arrears are selected", () => {
    const start = new Date(2026, 9, 1);
    const end = new Date(2026, 10, 1);
    assert.equal(_test.monthInRange(new Date(2026, 11, 1), start, end), false);
});

test("expired customer becomes paid immediately on monthly recharge", () => {
    assert.equal(_test.monthlyRechargePaymentStatus("Expired", "unpaid"), "paid");
    assert.equal(_test.monthlyRechargePaymentStatus("expired", "unpaid"), "paid");
});

test("active unpaid customer becomes paid after monthly recharge", () => {
    assert.equal(_test.monthlyRechargePaymentStatus("Active", "unpaid"), "paid");
});

test("active paid customer remains paid after recharge", () => {
    assert.equal(_test.monthlyRechargePaymentStatus("Active", "paid"), "paid");
});

test("Bulk Monthly wallet deposit clears old due and keeps remaining credit", () => {
    const result = _test.calculateMonthlySettlement(-200, 700, 500, false);
    assert.equal(result.dueCollected, 200);
    assert.equal(result.dueLeft, 0);
    assert.equal(result.balance, 500);
    assert.equal(result.walletBalance, 500);
});

test("Bulk Monthly wallet deposit does not deduct monthly bill immediately", () => {
    const result = _test.calculateMonthlySettlement(0, 1500, 500, false);
    assert.equal(result.balance, 1500);
    assert.equal(result.walletBalance, 1500);
});

test("Bulk Monthly wallet deposit with insufficient payment leaves due outstanding", () => {
    const result = _test.calculateMonthlySettlement(-1500, 500, 500, false);
    assert.equal(result.dueCollected, 500);
    assert.equal(result.dueLeft, 1000);
    assert.equal(result.balance, -1000);
});

test("December already taken from balance offers January", () => {
    const today = new Date(2026, 11, 4);
    const from = _test.firstUnpaidMonth(today, { payment_status: "paid", balance: 0, billing_cycle: "2027-01-03" });
    const start = _test.rechargeMonthStart(from, 0, 0);
    assert.equal(start.getFullYear(), 2027);
    assert.equal(start.getMonth(), 0);
});

test("unpaid customer is still offered December", () => {
    const today = new Date(2026, 11, 4);
    const from = _test.firstUnpaidMonth(today, { payment_status: "unpaid", balance: 0, billing_cycle: "2027-01-03" });
    assert.equal(from.getMonth(), 11);
});

test("existing customer daily recharge extends from saved billing date", () => {
    const end = _test.dailyRechargeEndDate(
        new Date(2026, 11, 10),
        "2026-11-10",
        31
    );
    assert.equal(end.getFullYear(), 2026);
    assert.equal(end.getMonth(), 11);
    assert.equal(end.getDate(), 11);
});

test("new customer daily recharge starts from today when no billing date exists", () => {
    const end = _test.dailyRechargeEndDate(
        new Date(2026, 11, 10),
        null,
        31
    );
    assert.equal(end.getFullYear(), 2027);
    assert.equal(end.getMonth(), 0);
    assert.equal(end.getDate(), 10);
});


test("monthly wallet renewal derives next promise date from billing_cycle, not manual promise extension", () => {
    const { monthlyRenewalPromiseSql } = require("../services/customers/customer-auto-expire.service")._test;
    const sql = monthlyRenewalPromiseSql("promise_date", "billing_cycle");
    assert.match(sql, /DATE_ADD\(`billing_cycle`, INTERVAL 1 MONTH\)/);
    assert.ok(sql.indexOf("`billing_cycle`") < sql.indexOf("`promise_date`"));
});

test("monthly wallet renewal falls back to promise_date only when billing_cycle is unavailable", () => {
    const { monthlyRenewalPromiseSql } = require("../services/customers/customer-auto-expire.service")._test;
    const sql = monthlyRenewalPromiseSql("promise_date", null);
    assert.match(sql, /DATE_ADD\(`promise_date`, INTERVAL 1 MONTH\)/);
});

test("clearing this month's negative due advances billing cycle to next month", () => {
    assert.equal(_test.shouldAdvanceMonthlyCycleAfterSettlement({
        isDeposit: false,
        billingType: "Monthly",
        previousDue: 500,
        dueLeft: 0,
        currentMonthSelected: true
    }), true);
});

test("partial due payment does not advance billing cycle", () => {
    assert.equal(_test.shouldAdvanceMonthlyCycleAfterSettlement({
        isDeposit: false,
        billingType: "Monthly",
        previousDue: 500,
        dueLeft: 200,
        currentMonthSelected: true
    }), false);
});

test("Advance deposit does not advance billing cycle", () => {
    assert.equal(_test.shouldAdvanceMonthlyCycleAfterSettlement({
        isDeposit: true,
        billingType: "Monthly",
        previousDue: 500,
        dueLeft: 0,
        currentMonthSelected: true
    }), false);
});


test("current-month selection helper safely handles an unset selected month", () => {
    assert.equal(_test.isCurrentMonthSelected(
        new Date(2026, 11, 11),
        new Date(2026, 11, 1),
        new Date(2026, 11, 31)
    ), true);
    assert.equal(_test.isCurrentMonthSelected(
        new Date(2026, 11, 11),
        new Date(2026, 10, 1),
        null
    ), false);
});


test("monthly bill settlement syncs promise date to the advanced billing cycle", () => {
    assert.equal(_test.monthlyRechargePromiseDate({
        advanceMonthlyCycle: true,
        existingPromiseDate: "2026-12-10 23:13:00",
        newBillingCycle: "2027-01-02 06:00:00"
    }), "2027-01-02 06:00:00");
});

test("monthly recharge without cycle advancement preserves promise date", () => {
    assert.equal(_test.monthlyRechargePromiseDate({
        advanceMonthlyCycle: false,
        existingPromiseDate: "2026-12-10 23:13:00",
        newBillingCycle: "2027-01-02 06:00:00"
    }), "2026-12-10 23:13:00");
});

test("Advance deposit never changes promise date", () => {
    assert.equal(_test.monthlyRechargePromiseDate({
        advanceMonthlyCycle: false,
        existingPromiseDate: "2026-12-10 23:13:00",
        newBillingCycle: "2027-01-02 06:00:00",
        isDeposit: true
    }), "2026-12-10 23:13:00");
});
