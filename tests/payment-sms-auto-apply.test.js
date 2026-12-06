"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { isIncoming, parseReference, normalizePhone, monthsFor } = require("../services/payment/paymentSmsAutoApply.service");

test("only received messages count", () => {
    assert.equal(isIncoming("You have received Tk 500.00 from 01712345678. Ref C1001. TrxID AB12CD34EF"), true);
    assert.equal(isIncoming("You have sent Tk 500.00 to 01712345678. TrxID AB12CD34EF"), false);
    assert.equal(isIncoming("Cash Out Tk 500.00 successful. TrxID AB12CD34EF"), false);
    assert.equal(isIncoming("Payment to Shop Tk 500 received confirmation TrxID AB12CD34EF"), false);
});

test("reference is read when present", () => {
    assert.equal(parseReference("received Tk 500 from 01712345678. Ref C1001. Fee Tk 0"), "C1001");
    assert.equal(parseReference("Reference: rahim_net"), "rahim_net");
    assert.equal(parseReference("received Tk 500 from 01712345678"), null);
});

test("phone formats", () => {
    assert.equal(normalizePhone("01712345678"), "01712345678");
    assert.equal(normalizePhone("+8801712345678"), "01712345678");
    assert.equal(normalizePhone("123"), null);
});

test("amount must be an exact number of months", () => {
    assert.equal(monthsFor(500, 500), 1);
    assert.equal(monthsFor(1500, 500), 3);
    assert.equal(monthsFor(700, 500), null);
    assert.equal(monthsFor(500, 0), null);
    assert.equal(monthsFor(6500, 500), null);
});
