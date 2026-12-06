"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const sslcommerz = require("../services/payment/sslcommerz.service");

const originalFetch = global.fetch;

test.afterEach(() => {
    global.fetch = originalFetch;
});

test("SSLCommerz checkout registers the server-side IPN listener URL", async () => {
    let requestBody = null;

    global.fetch = async (_url, options = {}) => {
        requestBody = new URLSearchParams(options.body || "");
        return new Response(JSON.stringify({
            status: "SUCCESS",
            GatewayPageURL: "https://sandbox.sslcommerz.com/gwprocess/test"
        }), {
            status: 200,
            headers: { "content-type": "application/json" }
        });
    };

    const result = await sslcommerz.initiate({
        credentials: {
            store_id: "sandbox-store",
            store_password: "sandbox-password"
        },
        environment: "sandbox",
        transaction: {
            transactionId: "ISPTEST123456",
            transaction_id: "ISPTEST123456",
            amount: 150,
            purpose: "customer_bill"
        },
        customer: { name: "Test Customer" },
        urls: {
            callback: "https://app.example.com/api/payment-gateway/sslcommerz/callback/ISPTEST123456",
            ipn: "https://app.example.com/api/payment-gateway/ipn/sslcommerz"
        }
    });

    assert.equal(result.paymentUrl, "https://sandbox.sslcommerz.com/gwprocess/test");
    assert.equal(
        requestBody.get("ipn_url"),
        "https://app.example.com/api/payment-gateway/ipn/sslcommerz"
    );
    assert.equal(
        requestBody.get("success_url"),
        "https://app.example.com/api/payment-gateway/sslcommerz/callback/ISPTEST123456"
    );
});

