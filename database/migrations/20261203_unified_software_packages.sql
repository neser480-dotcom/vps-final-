-- AmaderBill unified software packages.
-- Safe, additive migration: never deletes ISP/customer/payment/invoice/OLT data.
-- Paid billing records and paid invoices are intentionally left unchanged.

SET @has_package_id = (
    SELECT COUNT(*)
    FROM information_schema.COLUMNS
    WHERE TABLE_SCHEMA = DATABASE()
      AND TABLE_NAME = 'software_billing_settings'
      AND COLUMN_NAME = 'package_id'
);
SET @ddl = IF(
    @has_package_id = 0,
    'ALTER TABLE software_billing_settings ADD COLUMN package_id INT UNSIGNED NULL AFTER user_id',
    'SELECT 1'
);
PREPARE add_package_id FROM @ddl;
EXECUTE add_package_id;
DEALLOCATE PREPARE add_package_id;

START TRANSACTION;

-- Retire old package options without deleting rows referenced by historical billing.
UPDATE software_packages
SET status = 'inactive',
    signup_fee = 0
WHERE package_code NOT IN ('AB-400','AB-800','AB-1200','AB-2000','AB-4000');

INSERT INTO software_packages
    (package_code, package_name, customer_limit, signup_fee, monthly_fee, status)
VALUES
    ('AB-400',   'P1',  500, 0, 1000, 'active'),
    ('AB-800',   'P2',  800, 0, 1500, 'active'),
    ('AB-1200',  'P3', 1200, 0, 2000, 'active'),
    ('AB-2000',  'P4', 2000, 0, 3000, 'active'),
    ('AB-4000',  'P5', 4000, 0, 5000, 'active')
ON DUPLICATE KEY UPDATE
    package_name = VALUES(package_name),
    customer_limit = VALUES(customer_limit),
    signup_fee = 0,
    monthly_fee = VALUES(monthly_fee),
    status = 'active';

-- Keep existing ISP subscriptions on the smallest tier that safely fits their
-- current customer count. Accounts above 4,000 retain their existing package.
INSERT INTO software_billing_settings
    (company_id, user_id, package_id, monthly_fee)
SELECT
    s.company_id,
    s.user_id,
    CASE
        WHEN COUNT(c.id) <= 500 THEN p1.id
        WHEN COUNT(c.id) <= 800 THEN p2.id
        WHEN COUNT(c.id) <= 1200 THEN p3.id
        WHEN COUNT(c.id) <= 2000 THEN p4.id
        WHEN COUNT(c.id) <= 4000 THEN p5.id
        ELSE s.package_id
    END AS selected_package_id,
    CASE
        WHEN COUNT(c.id) <= 500 THEN p1.monthly_fee
        WHEN COUNT(c.id) <= 800 THEN p2.monthly_fee
        WHEN COUNT(c.id) <= 1200 THEN p3.monthly_fee
        WHEN COUNT(c.id) <= 2000 THEN p4.monthly_fee
        WHEN COUNT(c.id) <= 4000 THEN p5.monthly_fee
        ELSE COALESCE(oldp.monthly_fee, bs.monthly_fee, 0)
    END AS selected_monthly_fee
FROM (
    SELECT company_id, user_id, MAX(id) AS latest_id
    FROM software_billing_notifications
    WHERE billing_type = 'monthly'
      AND status IN ('paid','unpaid')
    GROUP BY company_id, user_id
) latest
INNER JOIN software_billing_notifications s ON s.id = latest.latest_id
LEFT JOIN software_billing_settings bs
    ON bs.company_id = s.company_id AND bs.user_id = s.user_id
LEFT JOIN software_packages oldp ON oldp.id = s.package_id
LEFT JOIN customers c ON c.company_id = s.company_id
LEFT JOIN software_packages p1 ON p1.package_code = 'AB-400' AND p1.status = 'active'
LEFT JOIN software_packages p2 ON p2.package_code = 'AB-800' AND p2.status = 'active'
LEFT JOIN software_packages p3 ON p3.package_code = 'AB-1200' AND p3.status = 'active'
LEFT JOIN software_packages p4 ON p4.package_code = 'AB-2000' AND p4.status = 'active'
LEFT JOIN software_packages p5 ON p5.package_code = 'AB-4000' AND p5.status = 'active'
GROUP BY s.company_id, s.user_id, s.package_id, oldp.monthly_fee, bs.monthly_fee,
         p1.id, p1.monthly_fee, p2.id, p2.monthly_fee, p3.id, p3.monthly_fee,
         p4.id, p4.monthly_fee, p5.id, p5.monthly_fee
ON DUPLICATE KEY UPDATE
    package_id = VALUES(package_id),
    monthly_fee = VALUES(monthly_fee);

-- Mirror the active subscription reference for legacy code paths.
UPDATE users u
INNER JOIN software_billing_settings bs
    ON bs.company_id = u.company_id AND bs.user_id = u.id
SET u.package_id = bs.package_id
WHERE bs.package_id IS NOT NULL;

-- Reprice only the latest currently-unpaid monthly bill. Paid rows/invoices are untouched.
UPDATE software_billing_notifications s
INNER JOIN (
    SELECT company_id, user_id, MAX(id) AS latest_id
    FROM software_billing_notifications
    WHERE billing_type = 'monthly' AND status = 'unpaid'
    GROUP BY company_id, user_id
) latest ON latest.latest_id = s.id
INNER JOIN software_billing_settings bs
    ON bs.company_id = s.company_id AND bs.user_id = s.user_id
INNER JOIN software_packages p ON p.id = bs.package_id
SET s.package_id = p.id,
    s.package_code = p.package_code,
    s.amount = p.monthly_fee,
    s.rate_per_user = p.monthly_fee
WHERE p.package_code IN ('AB-400','AB-800','AB-1200','AB-2000','AB-4000');

UPDATE invoices i
INNER JOIN software_billing_notifications s ON s.id = i.billing_id
INNER JOIN (
    SELECT company_id, user_id, MAX(id) AS latest_id
    FROM software_billing_notifications
    WHERE billing_type = 'monthly' AND status = 'unpaid'
    GROUP BY company_id, user_id
) latest ON latest.latest_id = s.id
SET i.amount = s.amount
WHERE i.status = 'unpaid'
  AND i.type = 'monthly';

COMMIT;
