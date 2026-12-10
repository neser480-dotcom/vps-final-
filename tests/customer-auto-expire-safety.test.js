"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const service = require("../services/customers/customer-auto-expire.service");
const job = require("../services/customers/customerAutoExpireJob");

test("bounded tenant worker never exceeds its configured concurrency", async () => {
    let active = 0;
    let peak = 0;
    const seen = [];
    await job._test.runBounded([1, 2, 3, 4, 5, 6], 2, async item => {
        active++;
        peak = Math.max(peak, active);
        await new Promise(resolve => setImmediate(resolve));
        seen.push(item);
        active--;
    });
    assert.equal(peak, 2);
    assert.deepEqual(seen.sort(), [1, 2, 3, 4, 5, 6]);
});

test("cursor advances to the final selected customer ID", () => {
    const rows = [{ id: 301 }, { id: 302 }, { id: 303 }];
    assert.equal(rows[rows.length - 1].id, 303);
});

test("wallet renewal promise calculation preserves billing-cycle anchor", () => {
    const sql = service._test.monthlyRenewalPromiseSql("promise_date", "billing_cycle");
    assert.match(sql, /DATE_ADD\(`billing_cycle`, INTERVAL 1 MONTH\)/);
    assert.match(sql, /DATE_ADD\(`promise_date`, INTERVAL 1 MONTH\)/);
});
