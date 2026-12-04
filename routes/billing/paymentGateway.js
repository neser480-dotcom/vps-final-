"use strict";

/*
|--------------------------------------------------------------------------
| PAYMENT GATEWAY ROUTES        (mounted at /api/payment-gateway)
|--------------------------------------------------------------------------
| Admin        GET  /  /csrf  /list         POST /save
| Checkout     POST /create                 (logged in, CSRF)
| Public       GET  /pay/:slug              POST /public/quote  /public/create
| Nagad        GET  /nagad/callback/:transactionId
| Result       GET  /result|success|fail|cancel/:transactionId
|
| Security
|   * /create and /save keep the controller's own CSRF check.
|   * Public + callback routes have no session, so they are rate limited
|     and (for POST) must come from the same host.
|   * Callback/result never trust the browser; the controller confirms
|     with the gateway's server-side Verify API.
|--------------------------------------------------------------------------
*/

const express = require("express");

const router = express.Router();

/* background safety net: re-checks stuck payments every 5 min */
require("../../services/payment/paymentReconcile.service").start();

const controller = require("../../controllers/billing/paymentGateway.controller");
const security = require("../../middleware/security");
const paymentSmsGateway = require("../../services/payment/paymentSmsGateway.service");

const publicLimiter = security.authLimiter({
    windowMs: 15 * 60 * 1000,
    max: 40,
    message: {
        success: false,
        code: "TOO_MANY_REQUESTS",
        message: "Too many requests. Please try again later."
    }
});

const callbackLimiter = security.authLimiter({
    windowMs: 15 * 60 * 1000,
    max: 120,
    message: {
        success: false,
        code: "TOO_MANY_REQUESTS",
        message: "Too many requests. Please try again later."
    }
});

/*
 * Public POSTs have no CSRF token: accept only same-host browsers.
 */
function sameHostOnly(req, res, next) {
    const origin = req.get("origin");

    if (origin) {
        let host = "";

        try {
            host = new URL(origin).host;
        } catch (_) {
            host = "";
        }

        if (host !== req.get("host")) {
            return res.status(403).json({
                success: false,
                message: "Invalid request origin."
            });
        }
    }

    return next();
}

/* Android SMS inbox: SMS is review evidence, never payment verification. */
router.post("/sms/inbox", callbackLimiter, async (req, res) => {
    try {
        const data = await paymentSmsGateway.ingest(req);
        return res.status(202).json({ success: true, data });
    } catch (error) {
        return res.status(error.status || 500).json({
            success: false,
            message: error.status ? error.message : "Unable to store SMS notification."
        });
    }
});

/* ---------------- admin ---------------- */
router.get("/", controller.page);
router.get("/csrf", controller.csrf);
router.get("/list", controller.list);
router.post("/save", controller.save);

/* ---------------- checkout (logged in) ---------------- */
router.post("/create", controller.createPayment);

/* ---------------- public customer checkout ---------------- */
router.get("/pay/:slug", publicLimiter, controller.publicPage);
router.get("/public/company/:companyId", publicLimiter, controller.publicCompanyProfile);
router.post("/public/quote", publicLimiter, sameHostOnly, controller.publicQuote);
router.post("/public/create", publicLimiter, sameHostOnly, controller.publicCreate);

router.post("/public/gateways", publicLimiter, sameHostOnly, controller.publicGateways);

/* ---------------- software billing (registration fee / monthly bill) ---------------- */
router.get("/review", controller.reviewPage);
router.get("/review/list", controller.reviewList);
router.post("/review/action", controller.reviewAction);
router.get("/refund/list", controller.refundList);
router.post("/refund/request", controller.refundRequest);
router.post("/refund/reconcile", controller.refundReconcile);
router.post("/refund/resolve", controller.refundResolve);
router.get("/sms/list", controller.smsInboxList);
router.post("/sms/review", controller.smsInboxAction);
router.get("/status/:transactionId", controller.statusJson);

router.get("/software/pay", controller.softwarePage);
router.get("/software/info", controller.softwareInfo);

/* ---------------- gateway callback (browser return; GET or POST) ----------------
 * bKash / Nagad / ShurjoPay redirect with GET, SSLCommerz posts.
 * Nothing in the request is trusted; the payment is verified server-side.
 */
router.get("/demo/:transactionId", callbackLimiter, controller.demoPage);
router.post(
    "/demo/:transactionId/complete",
    callbackLimiter,
    sameHostOnly,
    express.urlencoded({ extended: false }),
    controller.demoComplete
);

router.all(
    "/:gateway/callback/:transactionId",
    callbackLimiter,
    controller.gatewayCallback
);

/* ---------------- ShurjoPay asynchronous IPN (verified server-to-server) ---------------- */
router.post("/ipn/:gateway", callbackLimiter, controller.ipn);

/* ---------------- result pages (state comes from the database) ---------------- */
router.get("/result/:transactionId", callbackLimiter, controller.result);
router.get("/success/:transactionId", callbackLimiter, controller.success);
router.get("/fail/:transactionId", callbackLimiter, controller.fail);
router.get("/cancel/:transactionId", callbackLimiter, controller.cancel);

module.exports = router;
