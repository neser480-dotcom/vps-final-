"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { dhakaNow, plusOneMonth, firstActivation } = require("../services/customers/first-activation");

const db = rows => ({ query: async () => [rows] });
const base = { customerId: 1, status: "Expired", balance: 1500, monthlyBill: 500 };

test("dates", () => {
    assert.equal(dhakaNow(new Date("2026-12-04T18:00:00Z")), "2026-12-05 00:00:00");
    assert.equal(plusOneMonth("2026-12-05 16:22:00"), "2027-01-05 16:22:00");
    assert.equal(plusOneMonth("2027-01-31 10:00:00"), "2027-02-28 10:00:00");
});

test("first full recharge takes one month", async () => {
    const r = await firstActivation(db([]), base);
    assert.equal(r.balance, 1000);
});

test("not applied to old, active or underpaid customers", async () => {
    assert.equal(await firstActivation(db([{ id: 9 }]), base), null);
    assert.equal(await firstActivation(db([]), { ...base, status: "Active" }), null);
    assert.equal(await firstActivation(db([]), { ...base, balance: 300 }), null);
});
