ALTER TABLE payment_sms_devices
  ADD COLUMN api_token_hash CHAR(64) NULL,
  ADD COLUMN device_name VARCHAR(120) NULL,
  ADD COLUMN last_seen_at DATETIME NULL,
  ADD COLUMN created_by BIGINT UNSIGNED NULL;

CREATE TABLE IF NOT EXISTS payment_sms_pairing_codes (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  company_id BIGINT UNSIGNED NOT NULL,
  code_hash CHAR(64) NOT NULL,
  created_by BIGINT UNSIGNED NOT NULL,
  expires_at DATETIME NOT NULL,
  used_at DATETIME NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_sms_pairing_code_hash (code_hash),
  KEY idx_sms_pairing_company_expiry (company_id, expires_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
