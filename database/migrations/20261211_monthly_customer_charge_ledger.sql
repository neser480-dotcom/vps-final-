-- Idempotent customer-level monthly bill ledger.
-- Apply before deploying the Month Start code or running the catch-up script.
CREATE TABLE IF NOT EXISTS monthly_customer_billing_charges (
    company_id BIGINT NOT NULL,
    customer_id BIGINT NOT NULL,
    period CHAR(7) NOT NULL,
    amount DECIMAL(12,2) NOT NULL,
    source VARCHAR(20) NOT NULL DEFAULT 'month_start',
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (company_id, customer_id, period),
    KEY idx_monthly_customer_charge_period (company_id, period)
) ENGINE=InnoDB;
