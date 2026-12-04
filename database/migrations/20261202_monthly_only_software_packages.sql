-- AmaderBill: one monthly subscription fee per software package.
-- Existing package rows are retired from new registrations but retained so
-- historical ISP accounts can continue using their current package fee.
START TRANSACTION;

UPDATE software_packages
SET status = 'inactive',
    signup_fee = 0;

INSERT INTO software_packages
    (package_code, package_name, customer_limit, signup_fee, monthly_fee, status)
SELECT 'AB-400', '400 Users', 400, 0, 1000, 'active'
WHERE NOT EXISTS (
    SELECT 1 FROM software_packages WHERE package_code = 'AB-400'
);
UPDATE software_packages
SET package_name = '400 Users',
    customer_limit = 400,
    signup_fee = 0,
    monthly_fee = 1000,
    status = 'active'
WHERE package_code = 'AB-400';

INSERT INTO software_packages
    (package_code, package_name, customer_limit, signup_fee, monthly_fee, status)
SELECT 'AB-800', '800 Users', 800, 0, 1500, 'active'
WHERE NOT EXISTS (
    SELECT 1 FROM software_packages WHERE package_code = 'AB-800'
);
UPDATE software_packages
SET package_name = '800 Users',
    customer_limit = 800,
    signup_fee = 0,
    monthly_fee = 1500,
    status = 'active'
WHERE package_code = 'AB-800';

INSERT INTO software_packages
    (package_code, package_name, customer_limit, signup_fee, monthly_fee, status)
SELECT 'AB-1200', '1200 Users', 1200, 0, 2000, 'active'
WHERE NOT EXISTS (
    SELECT 1 FROM software_packages WHERE package_code = 'AB-1200'
);
UPDATE software_packages
SET package_name = '1200 Users',
    customer_limit = 1200,
    signup_fee = 0,
    monthly_fee = 2000,
    status = 'active'
WHERE package_code = 'AB-1200';

INSERT INTO software_packages
    (package_code, package_name, customer_limit, signup_fee, monthly_fee, status)
SELECT 'AB-2000', '2000 Users', 2000, 0, 3000, 'active'
WHERE NOT EXISTS (
    SELECT 1 FROM software_packages WHERE package_code = 'AB-2000'
);
UPDATE software_packages
SET package_name = '2000 Users',
    customer_limit = 2000,
    signup_fee = 0,
    monthly_fee = 3000,
    status = 'active'
WHERE package_code = 'AB-2000';

INSERT INTO software_packages
    (package_code, package_name, customer_limit, signup_fee, monthly_fee, status)
SELECT 'AB-4000', '4000 Users', 4000, 0, 5000, 'active'
WHERE NOT EXISTS (
    SELECT 1 FROM software_packages WHERE package_code = 'AB-4000'
);
UPDATE software_packages
SET package_name = '4000 Users',
    customer_limit = 4000,
    signup_fee = 0,
    monthly_fee = 5000,
    status = 'active'
WHERE package_code = 'AB-4000';

COMMIT;
