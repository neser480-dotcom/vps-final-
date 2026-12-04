"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const bkash = require("../services/payment/bkash.service");
const sslcommerz = require("../services/payment/sslcommerz.service");

const originalFetch = global.fetch;
let calls = [];

function fakeFetch(handler) {
    calls = [];
    global.fetch = async (url, options = {}) => {
        const parsed = new URL(url);
        calls.push({ url: parsed, options });
        const data = handler(parsed, options, calls.length);
        return new Response(JSON.stringify(data), {
            status: 200,
            headers: { "content-type": "application/json" }
        });
    };
}

test.afterEach(() => {
    global.fetch = originalFetch;
});

test("bKash refund uses original payment and provider transaction references", async () => {
    fakeFetch((url, options, call) => {
        if (call === 1) return { id_token: "sandbox-token" };
        return {
            transactionStatus: "Completed",
            refundTrxID: "BK-REF-123",
            trxID: "BK-TRX-123",
            paymentID: "BK-PAY-123",
            amount: "125.00"
        };
    });

    const result = await bkash.initiateRefund({
        credentials: {
            app_key: "test-app",
            app_secret: "test-secret",
            username: "test-user",
            password: "test-password"
        },
        environment: "sandbox",
        transaction: {
            transaction_id: "ISP-ORDER-1",
            gateway_session_id: "BK-PAY-123",
            gateway_transaction_id: "BK-TRX-123"
        },
        amount: 125,
        reason: "Customer requested cancellation"
    });

    assert.equal(result.providerRefundId, "BK-REF-123");
    assert.equal(calls.length, 2);
    assert.match(calls[1].url.pathname, /\/tokenized\/checkout\/payment\/refund$/);
    const body = JSON.parse(calls[1].options.body);
    assert.equal(body.paymentID, "BK-PAY-123");
    assert.equal(body.trxID, "BK-TRX-123");
    assert.equal(body.amount, "125.00");
});

test("bKash refund status queries the original payment and transaction", async () => {
    fakeFetch((url, options, call) => {
        if (call === 1) return { id_token: "sandbox-token" };
        return {
            transactionStatus: "Completed",
            refundTrxID: "BK-REF-123",
            trxID: "BK-TRX-123",
            paymentID: "BK-PAY-123"
        };
    });

    const result = await bkash.queryRefund({
        credentials: {
            app_key: "test-app",
            app_secret: "test-secret",
            username: "test-user",
            password: "test-password"
        },
        environment: "sandbox",
        transaction: {
            gateway_session_id: "BK-PAY-123",
            gateway_transaction_id: "BK-TRX-123"
        },
        providerRefundId: "BK-REF-123"
    });

    assert.equal(result.status, "completed");
    assert.equal(calls.length, 2);
    assert.match(calls[1].url.pathname, /\/tokenized\/checkout\/payment\/refund\/status$/);
    assert.deepEqual(JSON.parse(calls[1].options.body), {
        paymentID: "BK-PAY-123",
        trxID: "BK-TRX-123"
    });
});

test("SSLCommerz refund initiation sends the required unique refund transaction ID", async () => {
    fakeFetch(() => ({
        APIConnect: "DONE",
        bank_tran_id: "BANK-TRX-1",
        refund_ref_id: "SSL-REF-1",
        status: "success"
    }));

    const result = await sslcommerz.initiateRefund({
        credentials: { store_id: "sandbox-store", store_password: "sandbox-password" },
        environment: "sandbox",
        transaction: { gateway_transaction_id: "BANK-TRX-1" },
        amount: 250,
        reason: "Customer refund",
        refundTransactionId: "RFDTEST123456789"
    });

    assert.equal(result.providerRefundId, "SSL-REF-1");
    assert.equal(calls.length, 1);
    assert.equal(calls[0].url.searchParams.get("bank_tran_id"), "BANK-TRX-1");
    assert.equal(calls[0].url.searchParams.get("refund_trans_id"), "RFDTEST123456789");
    assert.equal(calls[0].url.searchParams.get("refund_amount"), "250.00");
});

test("SSLCommerz refund status uses the provider refund reference", async () => {
    fakeFetch(() => ({
        APIConnect: "DONE",
        refund_ref_id: "SSL-REF-1",
        status: "refunded",
        refunded_on: "2026-11-29 12:00:00"
    }));

    const result = await sslcommerz.queryRefund({
        credentials: { store_id: "sandbox-store", store_password: "sandbox-password" },
        environment: "sandbox",
        providerRefundId: "SSL-REF-1"
    });

    assert.equal(result.status, "refunded");
    assert.equal(calls[0].url.searchParams.get("refund_ref_id"), "SSL-REF-1");
});

