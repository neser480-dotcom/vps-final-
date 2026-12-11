-- AmaderBill: tenant-safe Month Start and Auto Expire support.
-- Run during a maintenance window before deploying the application code.
-- Existing legacy monthly_billing_runs rows are retained under company_id=0.

CREATE TABLE IF NOT EXISTS monthly_billing_runs (
    company_id BIGINT NOT NULL,
    period CHAR(7) NOT NULL,
    ran_at DATETIME NOT NULL,
    affected INT NOT NULL DEFAULT 0,
    PRIMARY KEY (company_id, period)
) ENGINE=InnoDB;

SET @has_runs_company = (
    SELECT COUNT(*) FROM information_schema.COLUMNS
    WHERE TABLE_SCHEMA = DATABASE()
      AND TABLE_NAME = 'monthly_billing_runs'
      AND COLUMN_NAME = 'company_id'
);
SET @ddl = IF(@has_runs_company = 0,
    'ALTER TABLE monthly_billing_runs ADD COLUMN company_id BIGINT NOT NULL DEFAULT 0 FIRST',
    'SELECT 1');
PREPARE stmt FROM @ddl; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @runs_pk = (
    SELECT GROUP_CONCAT(COLUMN_NAME ORDER BY SEQ_IN_INDEX)
    FROM information_schema.STATISTICS
    WHERE TABLE_SCHEMA = DATABASE()
      AND TABLE_NAME = 'monthly_billing_runs'
      AND INDEX_NAME = 'PRIMARY'
);
SET @ddl = CASE
    WHEN COALESCE(@runs_pk, '') = 'company_id,period' THEN 'SELECT 1'
    WHEN COALESCE(@runs_pk, '') = '' THEN 'ALTER TABLE monthly_billing_runs ADD PRIMARY KEY (company_id, period)'
    ELSE 'ALTER TABLE monthly_billing_runs DROP PRIMARY KEY, ADD PRIMARY KEY (company_id, period)'
END;
PREPARE stmt FROM @ddl; EXECUTE stmt; DEALLOCATE PREPARE stmt;

CREATE TABLE IF NOT EXISTS monthly_billing_snapshots (
    id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
    period CHAR(7) NOT NULL,
    customer_id BIGINT NOT NULL,
    company_id BIGINT NULL,
    balance DECIMAL(12,2) NULL,
    payment_status VARCHAR(20) NULL,
    promise_date DATETIME NULL,
    KEY idx_period (period),
    KEY idx_customer (customer_id)
) ENGINE=InnoDB;

SET @has_snapshot_company = (
    SELECT COUNT(*) FROM information_schema.COLUMNS
    WHERE TABLE_SCHEMA = DATABASE()
      AND TABLE_NAME = 'monthly_billing_snapshots'
      AND COLUMN_NAME = 'company_id'
);
SET @ddl = IF(@has_snapshot_company = 0,
    'ALTER TABLE monthly_billing_snapshots ADD COLUMN company_id BIGINT NULL AFTER customer_id',
    'SELECT 1');
PREPARE stmt FROM @ddl; EXECUTE stmt; DEALLOCATE PREPARE stmt;

CREATE TABLE IF NOT EXISTS customer_auto_expire_cursors (
    company_id BIGINT NOT NULL,
    action VARCHAR(16) NOT NULL,
    last_customer_id BIGINT NOT NULL DEFAULT 0,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
        ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (company_id, action)
) ENGINE=InnoDB;

-- Durable retry queue: transient MikroTik/database failures must not hold
-- the main customer cursor or wait for a full cursor wrap.
CREATE TABLE IF NOT EXISTS customer_auto_expire_retries (
    company_id BIGINT NOT NULL,
    action VARCHAR(16) NOT NULL,
    customer_id BIGINT NOT NULL,
    attempts INT NOT NULL DEFAULT 0,
    next_attempt_at DATETIME NOT NULL,
    last_error VARCHAR(1000) NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
        ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (company_id, action, customer_id),
    KEY idx_auto_expire_retry_due (company_id, action, next_attempt_at)
) ENGINE=InnoDB;
