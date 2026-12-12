CREATE TABLE IF NOT EXISTS customer_router_devices (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  company_id BIGINT UNSIGNED NOT NULL,
  customer_id BIGINT UNSIGNED NOT NULL,
  genieacs_device_id VARCHAR(512) NOT NULL,
  manufacturer VARCHAR(120) NULL,
  oui VARCHAR(16) NULL,
  product_class VARCHAR(160) NULL,
  model_name VARCHAR(160) NULL,
  hardware_version VARCHAR(120) NULL,
  software_version VARCHAR(160) NULL,
  serial_number VARCHAR(160) NULL,
  last_inform DATETIME NULL,
  status ENUM('enrolled','disabled') NOT NULL DEFAULT 'enrolled',
  enrolled_by BIGINT UNSIGNED NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_customer_router_acs_device (genieacs_device_id),
  KEY idx_customer_router_company_customer (company_id, customer_id),
  KEY idx_customer_router_company_status (company_id, status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS customer_router_audit (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  company_id BIGINT UNSIGNED NOT NULL,
  customer_id BIGINT UNSIGNED NOT NULL,
  router_device_id BIGINT UNSIGNED NOT NULL,
  actor_user_id BIGINT UNSIGNED NULL,
  action VARCHAR(40) NOT NULL,
  task_id VARCHAR(160) NULL,
  result VARCHAR(40) NOT NULL DEFAULT 'queued',
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_router_audit_company_device (company_id, router_device_id, created_at),
  KEY idx_router_audit_customer (company_id, customer_id, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS customer_router_consents (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  company_id BIGINT UNSIGNED NOT NULL,
  customer_id BIGINT UNSIGNED NOT NULL,
  consented_at DATETIME NULL,
  revoked_at DATETIME NULL,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_customer_router_consent (company_id, customer_id),
  KEY idx_customer_router_consent_active (company_id, customer_id, revoked_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
