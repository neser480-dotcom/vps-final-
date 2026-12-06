-- Auto-activate from a received mobile-money SMS (bKash / Nagad / Rocket).
-- Only devices listed here may auto-apply, and only for their own company.
CREATE TABLE IF NOT EXISTS payment_sms_devices (
    device_id VARCHAR(100) NOT NULL,
    company_id BIGINT UNSIGNED NOT NULL,
    enabled TINYINT(1) NOT NULL DEFAULT 1,
    note VARCHAR(120) NULL,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (device_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- One TrxID can be applied only once, whatever device forwards it.
CREATE TABLE IF NOT EXISTS payment_sms_applied (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    provider VARCHAR(20) NOT NULL,
    trx_id VARCHAR(80) NOT NULL,
    company_id BIGINT UNSIGNED NOT NULL,
    customer_db_id BIGINT UNSIGNED NOT NULL,
    inbox_id BIGINT UNSIGNED NOT NULL,
    payment_id BIGINT UNSIGNED NULL,
    amount DECIMAL(12,2) NOT NULL,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (id),
    UNIQUE KEY uq_sms_applied_trx (provider, trx_id),
    KEY idx_sms_applied_customer (customer_db_id, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

ALTER TABLE payment_sms_inbox
    ADD COLUMN auto_status ENUM('none','applied','skipped','failed') NOT NULL DEFAULT 'none',
    ADD COLUMN auto_note VARCHAR(255) NULL,
    ADD COLUMN auto_customer_id BIGINT UNSIGNED NULL;
