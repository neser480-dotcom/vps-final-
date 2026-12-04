-- Payment gateway reference idempotency.
--
-- Before applying, check whether any historical provider reference is already
-- attached to more than one transaction:
--
-- SELECT gateway, gateway_transaction_id, COUNT(*) AS copies
-- FROM payment_transactions
-- WHERE gateway_transaction_id IS NOT NULL
--   AND gateway_transaction_id <> ''
-- GROUP BY gateway, gateway_transaction_id
-- HAVING COUNT(*) > 1;
--
-- Resolve every returned duplicate against the provider merchant portal before
-- applying this migration. Do not delete or auto-merge payment rows.
--
-- MySQL permits multiple NULL values in a UNIQUE index. Pending transactions
-- therefore remain unaffected until the provider supplies a real reference.
ALTER TABLE payment_transactions
    ADD UNIQUE KEY uq_payment_gateway_reference
        (gateway, gateway_transaction_id);
