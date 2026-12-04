-- AmaderBill customer notification system (additive migration).
-- Run once against the ISP billing database before deploying the application.

CREATE TABLE IF NOT EXISTS customer_notifications (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  company_id INT NOT NULL,
  customer_pk INT NOT NULL,
  notification_type VARCHAR(40) NOT NULL,
  title VARCHAR(180) NOT NULL,
  body VARCHAR(1000) NOT NULL,
  data_json TEXT NULL,
  dedupe_key VARCHAR(160) NULL,
  is_read TINYINT(1) NOT NULL DEFAULT 0,
  sent_at DATETIME NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_customer_notification_dedupe (company_id, customer_pk, dedupe_key),
  KEY idx_customer_notifications_inbox (company_id, customer_pk, is_read, id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS customer_notification_devices (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  company_id INT NOT NULL,
  customer_pk INT NOT NULL,
  token_hash CHAR(64) NOT NULL,
  fcm_token VARCHAR(4096) NOT NULL,
  platform VARCHAR(16) NOT NULL DEFAULT 'android',
  device_name VARCHAR(120) NULL,
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  last_seen_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_customer_notification_token (token_hash),
  KEY idx_customer_notification_devices_owner (company_id, customer_pk, is_active)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS customer_notification_settings (
  company_id INT NOT NULL,
  notifications_enabled TINYINT(1) NOT NULL DEFAULT 1,
  due_reminders_enabled TINYINT(1) NOT NULL DEFAULT 1,
  due_days_before INT NOT NULL DEFAULT 3,
  due_reminder_time TIME NOT NULL DEFAULT '09:00:00',
  overdue_repeat_days INT NOT NULL DEFAULT 1,
  recharge_notifications_enabled TINYINT(1) NOT NULL DEFAULT 1,
  payment_notifications_enabled TINYINT(1) NOT NULL DEFAULT 1,
  ticket_notifications_enabled TINYINT(1) NOT NULL DEFAULT 1,
  package_notifications_enabled TINYINT(1) NOT NULL DEFAULT 1,
  updated_by INT NULL,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (company_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ETA is additive and guarded for repeatable migration runs.
SET @eta_column_exists = (
  SELECT COUNT(*) FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'support_tickets' AND COLUMN_NAME = 'eta_at'
);
SET @eta_ddl = IF(@eta_column_exists = 0,
  'ALTER TABLE support_tickets ADD COLUMN eta_at DATETIME NULL AFTER status',
  'SELECT 1');
PREPARE eta_stmt FROM @eta_ddl;
EXECUTE eta_stmt;
DEALLOCATE PREPARE eta_stmt;

-- Add the reminder clock-time setting when upgrading an already-created table.
SET @reminder_time_exists = (
  SELECT COUNT(*) FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'customer_notification_settings' AND COLUMN_NAME = 'due_reminder_time'
);
SET @reminder_time_ddl = IF(@reminder_time_exists = 0,
  "ALTER TABLE customer_notification_settings ADD COLUMN due_reminder_time TIME NOT NULL DEFAULT '09:00:00' AFTER due_days_before",
  'SELECT 1');
PREPARE reminder_time_stmt FROM @reminder_time_ddl;
EXECUTE reminder_time_stmt;
DEALLOCATE PREPARE reminder_time_stmt;


CREATE TABLE IF NOT EXISTS customer_notification_broadcasts (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  company_id INT NOT NULL,
  created_by INT NULL,
  title VARCHAR(180) NOT NULL,
  body VARCHAR(1000) NOT NULL,
  audience VARCHAR(20) NOT NULL DEFAULT 'all',
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_customer_notification_broadcasts_company (company_id, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
