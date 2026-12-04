"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { parseSms, isAcceptableSms } = require("../services/payment/paymentSmsGateway.service");

test("parses bKash transaction reference and amount", () => {
    const result = parseSms("bKash payment received Tk 1,250.00. TrxID ABC123456789", "bKash");
    assert.equal(result.provider, "bkash");
    assert.equal(result.trx_id, "ABC123456789");
    assert.equal(result.amount, 1250);
});

test("parses Nagad transaction reference and amount", () => {
    const result = parseSms("Nagad: Amount BDT 500.00 Transaction ID NAG12345678", "NAGAD");
    assert.equal(result.provider, "nagad");
    assert.equal(result.trx_id, "NAG12345678");
    assert.equal(result.amount, 500);
});

test("parses Rocket notifications", () => {
    const result = parseSms("DBBL Rocket received Tk 99.50 TXNID RKT12345678", "16216");
    assert.equal(result.provider, "rocket");
    assert.equal(result.trx_id, "RKT12345678");
    assert.equal(result.amount, 99.5);
});

test("unknown messages do not invent a provider or amount", () => {
    const result = parseSms("Your balance has changed", "Unknown");
    assert.equal(result.provider, "unknown");
    assert.equal(result.trx_id, null);
    assert.equal(result.amount, null);
});

test("detects provider from an explicitly mapped numeric sender ID", () => {
    const result = parseSms("Payment received Tk 250.00. TrxID MAP12345678", "bKash:16247");
    assert.equal(result.provider, "bkash");
    assert.equal(result.amount, 250);
    assert.equal(result.trx_id, "MAP12345678");
});

test("server accepts only recognizable payment SMS and rejects authentication messages", () => {
    const payment = parseSms("Payment received Tk 500.00. TrxID ABC12345678", "Nagad");
    assert.equal(isAcceptableSms(payment, "Payment received Tk 500.00. TrxID ABC12345678"), true);

    const otp = parseSms("Your bKash OTP is 123456", "bKash");
    assert.equal(isAcceptableSms(otp, "Your bKash OTP is 123456"), false);

    const incomplete = parseSms("bKash payment received Tk 500.00", "bKash");
    assert.equal(isAcceptableSms(incomplete, "bKash payment received Tk 500.00"), false);
});
