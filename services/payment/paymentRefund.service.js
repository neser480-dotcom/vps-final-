"use strict";

const crypto = require("crypto");
const db = require("../../config/database");
const paymentService = require("./payment.service");
const { getProvider } = require("./payment.factory");

class PaymentRefundError extends Error {
    constructor(message, status = 400) {
        super(message);
        this.name = "PaymentRefundError";
        this.status = status;
    }
}

function makeRefundId() {
    return "RFD" + Date.now().toString(36).toUpperCase() +
        crypto.randomBytes(6).toString("hex").toUpperCase();
}

async function getRefund(id) {
    const [rows] = await db.execute(
        "SELECT * FROM payment_refunds WHERE id = ? LIMIT 1", [id]
    );
    return rows[0] || null;
}

async function requestRefund({ paymentTransactionId, requestedBy, reason }) {
    const transaction = await paymentService.getTransactionById(Number(paymentTransactionId));
    if (!transaction || transaction.status !== "paid" || !transaction.applied_at) {
        throw new PaymentRefundError("Only a settled payment can be refunded.", 409);
    }
    if (!["bkash", "sslcommerz"].includes(String(transaction.gateway))) {
        throw new PaymentRefundError(
            "Automated refunds are not available for this provider. Use its merchant portal and record the case manually.",
            409
        );
    }
    if (!transaction.gateway_transaction_id || !transaction.gateway_session_id && transaction.gateway === "bkash") {
        throw new PaymentRefundError("The provider payment reference is incomplete.", 409);
    }

    const cleanReason = String(reason || "").trim().slice(0, 255);
    if (cleanReason.length < 3) {
        throw new PaymentRefundError("A refund reason of at least 3 characters is required.");
    }

    const amount = Number(transaction.amount);
    if (!Number.isFinite(amount) || amount <= 0) {
        throw new PaymentRefundError("Invalid original payment amount.");
    }

    const refundTransactionId = makeRefundId();
    let refundId;
    try {
        const [existingRows] = await db.execute(
            "SELECT id, status FROM payment_refunds WHERE payment_transaction_id = ? LIMIT 1",
            [transaction.id]
        );
        if (existingRows.length) {
            const existing = existingRows[0];
            if (existing.status !== "failed") {
                throw new PaymentRefundError("A refund request already exists for this payment.", 409);
            }
            const [retry] = await db.execute(
                `UPDATE payment_refunds
                 SET refund_transaction_id = ?, provider_refund_id = NULL,
                     status = 'requested', reason = ?, requested_by = ?,
                     processed_by = NULL, provider_response = NULL,
                     refunded_at = NULL, requested_at = NOW()
                 WHERE id = ? AND status = 'failed'`,
                [refundTransactionId, cleanReason, Number(requestedBy), existing.id]
            );
            if (retry.affectedRows !== 1) {
                throw new PaymentRefundError("Refund state changed; reload and try again.", 409);
            }
            refundId = Number(existing.id);
        } else {
            const [insert] = await db.execute(
                `INSERT INTO payment_refunds
                 (payment_transaction_id, company_id, user_id, scope, gateway, purpose,
                  refund_transaction_id, amount, currency, status, reason, requested_by)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'requested', ?, ?)`,
                [
                    transaction.id, transaction.company_id, transaction.user_id,
                    transaction.scope, transaction.gateway, transaction.purpose,
                    refundTransactionId, amount.toFixed(2), transaction.currency || "BDT",
                    cleanReason, Number(requestedBy)
                ]
            );
            refundId = Number(insert.insertId);
        }
    } catch (error) {
        if (error.code === "ER_DUP_ENTRY") {
            throw new PaymentRefundError("A refund request already exists for this payment.", 409);
        }
        throw error;
    }

    const refund = await getRefund(refundId);
    const gatewayRow = await paymentService.getGateway(
        transaction.company_id, transaction.gateway, transaction.scope
    );
    if (!gatewayRow || !gatewayRow.enabled) {
        await db.execute(
            "UPDATE payment_refunds SET status = 'failed', provider_response = ? WHERE id = ?", [JSON.stringify({ error: "Original merchant gateway configuration is unavailable; no provider request was sent." }), refundId]
        );
        throw new PaymentRefundError("The original merchant gateway configuration is unavailable; refund needs manual review.", 409);
    }

    try {
        const provider = getProvider(transaction.gateway);
        const result = await provider.initiateRefund({
            credentials: gatewayRow.credentials,
            environment: gatewayRow.environment,
            settings: gatewayRow.settings,
            transaction,
            amount,
            reason: cleanReason,
            refundTransactionId
        });
        const providerStatus = String(result.status || "").toLowerCase();
        const nextStatus = ["failed", "failure", "rejected"].includes(providerStatus)
            ? "failed"
            : result.providerRefundId
                ? "processing"
                : "needs_review";

        await db.execute(
            `UPDATE payment_refunds
             SET provider_refund_id = ?, status = ?, provider_response = ?, processed_by = ?
             WHERE id = ? AND status = 'requested'`,
            [
                result.providerRefundId || null, nextStatus,
                JSON.stringify(result.raw || {}), Number(requestedBy), refundId
            ]
        );
        return await getRefund(refundId);
    } catch (error) {
        await db.execute(
            `UPDATE payment_refunds
             SET status = 'needs_review', provider_response = ?, processed_by = ?
             WHERE id = ? AND status = 'requested'`,
            [JSON.stringify({ error: String(error.message).slice(0, 300) }),
                Number(requestedBy), refundId]
        );
        return await getRefund(refundId);
    }
}

async function reconcileRefund({ refundId, processedBy }) {
    const actorId = Number(processedBy) > 0 ? Number(processedBy) : null;
    const refund = await getRefund(Number(refundId));
    if (!refund) throw new PaymentRefundError("Refund request not found.", 404);
    if (refund.status === "refunded" || ["failed", "rejected"].includes(refund.status)) {
        return refund;
    }
    if (!refund.provider_refund_id) {
        throw new PaymentRefundError("Provider refund reference is not available; check the merchant portal.", 409);
    }

    const transaction = await paymentService.getTransactionById(refund.payment_transaction_id);
    if (!transaction) throw new PaymentRefundError("Original payment transaction not found.", 404);
    const gatewayRow = await paymentService.getGateway(
        transaction.company_id, transaction.gateway, transaction.scope
    );
    if (!gatewayRow) throw new PaymentRefundError("Original gateway configuration is unavailable.", 409);

    const provider = getProvider(transaction.gateway);
    const result = await provider.queryRefund({
        credentials: gatewayRow.credentials,
        environment: gatewayRow.environment,
        settings: gatewayRow.settings,
        transaction,
        providerRefundId: refund.provider_refund_id
    });
    const status = String(result.status || "").toLowerCase();
    const raw = result.raw || {};

    if (["refunded", "completed", "success", "successful"].includes(status)) {
        if (refund.purpose === "software_billing" || refund.purpose === "software_registration") {
            const conn = await db.getConnection();
            try {
                await conn.beginTransaction();
                const [lockedRefundRows] = await conn.execute(
                    "SELECT status FROM payment_refunds WHERE id = ? LIMIT 1 FOR UPDATE",
                    [refund.id]
                );
                if (!lockedRefundRows.length) {
                    throw new PaymentRefundError("Refund request not found.", 404);
                }
                if (lockedRefundRows[0].status === "refunded") {
                    await conn.commit();
                    return await getRefund(refund.id);
                }
                if (!["processing", "needs_review"].includes(lockedRefundRows[0].status)) {
                    throw new PaymentRefundError("Refund is no longer in a reconcilable state.", 409);
                }
                const [rows] = await conn.execute(
                    `SELECT p.id, p.billing_id, p.company_id, p.user_id, p.status,
                            b.status AS billing_status
                     FROM software_billing_payments p
                     INNER JOIN software_billing_notifications b
                       ON b.id = p.billing_id
                      AND b.company_id = p.company_id
                      AND b.user_id = p.user_id
                     WHERE p.id = ?
                     LIMIT 1 FOR UPDATE`,
                    [Number(transaction.applied_payment_id)]
                );
                if (!rows.length || rows[0].status !== "paid") {
                    throw new PaymentRefundError("Software billing payment is no longer in a refundable ledger state.", 409);
                }
                const [later] = await conn.execute(
                    `SELECT id FROM software_billing_notifications
                     WHERE company_id = ? AND user_id = ? AND id > ? AND status = 'paid'
                     LIMIT 1`,
                    [refund.company_id, refund.user_id, rows[0].billing_id]
                );
                if (later.length) {
                    throw new PaymentRefundError("A newer SaaS billing period is already paid; refund requires manual subscription review.", 409);
                }
                await conn.execute(
                    "UPDATE software_billing_payments SET status = 'refunded', payment_note = CONCAT(COALESCE(payment_note,''), ?) WHERE id = ?",
                    [` | Refunded: ${refund.refund_transaction_id}`, rows[0].id]
                );
                await conn.execute(
                    "UPDATE software_billing_notifications SET status = 'unpaid', paid_at = NULL, updated_at = NOW() WHERE id = ? AND status = 'paid'",
                    [rows[0].billing_id]
                );
                await conn.execute(
                    "UPDATE invoices SET status = 'unpaid', paid_date = NULL WHERE billing_id = ? AND company_id = ? AND user_id = ?",
                    [rows[0].billing_id, refund.company_id, refund.user_id]
                );
                const [otherAttempts] = await conn.execute(
                    `SELECT id, metadata FROM payment_transactions
                     WHERE company_id = ? AND user_id = ? AND purpose = ?
                       AND status IN ('pending','verified') AND id <> ?
                     FOR UPDATE`,
                    [refund.company_id, refund.user_id, refund.purpose, transaction.id]
                );
                for (const attempt of otherAttempts) {
                    const attemptMeta = paymentService.parseJson(attempt.metadata, {});
                    if (Number(attemptMeta?.request?.billing_id || 0) !== Number(rows[0].billing_id)) {
                        continue;
                    }
                    attemptMeta.refund_conflict = {
                        billing_id: Number(rows[0].billing_id),
                        original_transaction_id: transaction.transaction_id,
                        note: "Another payment attempt exists for a billing record that has since been refunded; verify provider status manually."
                    };
                    await conn.execute(
                        `UPDATE payment_transactions
                         SET status = 'needs_review', metadata = ?
                         WHERE id = ? AND status IN ('pending','verified')`,
                        [JSON.stringify(attemptMeta), attempt.id]
                    );
                }
                await conn.execute(
                    "UPDATE payment_transactions SET status = 'refunded' WHERE id = ? AND status = 'paid' AND applied_at IS NOT NULL",
                    [transaction.id]
                );
                await conn.execute(
                    `UPDATE payment_refunds SET status = 'refunded', provider_response = ?,
                     processed_by = ?, refunded_at = NOW() WHERE id = ? AND status IN ('processing','needs_review')`,
                    [JSON.stringify(raw), actorId, refund.id]
                );
                await conn.commit();
            } catch (error) {
                await conn.rollback();
                await db.execute(
                    "UPDATE payment_refunds SET status = 'needs_review', provider_response = ? WHERE id = ? AND status IN ('processing','needs_review')",
                    [JSON.stringify({ ...raw, ledger_error: String(error.message).slice(0, 300) }), refund.id]
                );
                if (error instanceof PaymentRefundError) throw error;
                throw error;
            } finally {
                conn.release();
            }
        } else {
            await db.execute(
                "UPDATE payment_refunds SET status = 'needs_review', provider_response = ? WHERE id = ? AND status IN ('processing','needs_review')",
                [JSON.stringify({ ...raw, ledger_action_required: "Customer recharge reversal must be reviewed against the customer's current balance and billing-cycle history." }), refund.id]
            );
        }
    } else if (["failed", "rejected", "cancelled"].includes(status)) {
        await db.execute(
            "UPDATE payment_refunds SET status = 'failed', provider_response = ?, processed_by = ? WHERE id = ? AND status IN ('processing','needs_review')",
            [JSON.stringify(raw), actorId, refund.id]
        );
    } else {
        await db.execute(
            "UPDATE payment_refunds SET provider_response = ?, processed_by = ? WHERE id = ? AND status IN ('processing','needs_review')",
            [JSON.stringify(raw), actorId, refund.id]
        );
    }
    return await getRefund(refund.id);
}


async function reconcilePendingRefunds(limit = 25) {
    const batch = Math.max(1, Math.min(100, Number(limit) || 25));
    const [rows] = await db.execute(
        `SELECT id FROM payment_refunds
         WHERE status = 'processing' AND provider_refund_id IS NOT NULL
         ORDER BY id ASC LIMIT ${batch}`
    );
    let checked = 0;
    let refunded = 0;
    let needsReview = 0;
    for (const row of rows) {
        try {
            const result = await reconcileRefund({ refundId: row.id, processedBy: null });
            checked++;
            if (result?.status === "refunded") refunded++;
            if (result?.status === "needs_review") needsReview++;
        } catch (error) {
            console.error(`PAYMENT REFUND RECONCILE ERROR [${row.id}]:`, error.message);
        }
    }
    return { checked, refunded, needs_review: needsReview };
}


async function resolveManualRefund({ refundId, processedBy, note, providerRefundId }) {
    const refund = await getRefund(Number(refundId));
    if (!refund) throw new PaymentRefundError("Refund request not found.", 404);
    if (refund.status !== "needs_review") {
        throw new PaymentRefundError("Only refunds awaiting manual review can be resolved.", 409);
    }
    const providerRef = String(providerRefundId || refund.provider_refund_id || "").trim().slice(0, 150);
    if (providerRef.length < 3) {
        throw new PaymentRefundError("Enter the provider refund reference confirmed in the merchant portal.", 400);
    }
    const cleanNote = String(note || "").trim().slice(0, 500);
    if (cleanNote.length < 5) {
        throw new PaymentRefundError("Describe the completed ledger reconciliation (at least 5 characters).");
    }
    const response = paymentService.parseJson(refund.provider_response, {});
    const hasProviderEvidence =
        response.ledger_action_required ||
        response.ledger_error ||
        response.error ||
        response.status ||
        response.transactionStatus ||
        response.APIConnect;
    if (!hasProviderEvidence) {
        throw new PaymentRefundError("This refund is not awaiting manual provider/ledger confirmation.", 409);
    }
    const conn = await db.getConnection();
    try {
        await conn.beginTransaction();
        const [result] = await conn.execute(
            `UPDATE payment_refunds
             SET status = 'refunded', provider_refund_id = ?, processed_by = ?, refunded_at = NOW(),
                 provider_response = ?
             WHERE id = ? AND status = 'needs_review'`,
            [
                providerRef,
                Number(processedBy),
                JSON.stringify({
                    ...response,
                    manual_provider_refund_confirmed: true,
                    manual_reconciliation_note: cleanNote
                }),
                refund.id
            ]
        );
        if (result.affectedRows !== 1) {
            throw new PaymentRefundError("Refund status changed; reload and try again.", 409);
        }
        await conn.execute(
            "UPDATE payment_transactions SET status = 'refunded' WHERE id = ? AND status = 'paid' AND applied_at IS NOT NULL",
            [refund.payment_transaction_id]
        );
        await conn.commit();
    } catch (error) {
        await conn.rollback();
        throw error;
    } finally {
        conn.release();
    }
    return await getRefund(refund.id);
}

module.exports = { PaymentRefundError, requestRefund, reconcileRefund, reconcilePendingRefunds, resolveManualRefund, getRefund };
