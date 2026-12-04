
"use strict";

const crypto = require("crypto");
const db = require("../config/database");

const MONTHLY_NOTICE_DAYS = 7;
const MONTHLY_NOTICE_MS =
    MONTHLY_NOTICE_DAYS * 24 * 60 * 60 * 1000;

function normalizeRole(role) {
    return String(role || "")
        .trim()
        .toLowerCase()
        .replace(/[\s_-]+/g, "");
}

function isSuperAdmin(req) {
    return normalizeRole(req.session?.role) === "superadmin";
}

function createCsrfToken() {
    return crypto.randomBytes(32).toString("hex");
}

function ensureCsrf(req) {
    if (!req.session.csrf_token) {
        req.session.csrf_token = createCsrfToken();
    }

    return req.session.csrf_token;
}

function verifyCsrf(req) {
    const sessionToken = String(req.session?.csrf_token || "");
    const postedToken = String(
        req.body?.csrf_token ||
        req.body?.csrf ||
        ""
    );

    if (
        !sessionToken ||
        !postedToken ||
        sessionToken.length !== postedToken.length
    ) {
        return false;
    }

    return crypto.timingSafeEqual(
        Buffer.from(sessionToken),
        Buffer.from(postedToken)
    );
}

function userId(req) {
    return Number(req.session?.user_id || 0);
}

function companyId(req) {
    return Number(
        req.session?.company_id ||
        req.session?.companyId ||
        0
    );
}

function getMonthlyInfo(billing) {
    if (
        !billing ||
        String(billing.billing_type || "").toLowerCase() !== "monthly"
    ) {
        return {
            monthly_notice: false,
            monthly_expired: false,
            monthly_required: false,
            monthly_days_remaining: null
        };
    }

    if (!billing.due_date) {
        return {
            monthly_notice: true,
            monthly_expired: true,
            monthly_required: true,
            monthly_days_remaining: null
        };
    }

    const dueTimestamp = new Date(billing.due_date).getTime();

    if (!Number.isFinite(dueTimestamp)) {
        return {
            monthly_notice: true,
            monthly_expired: true,
            monthly_required: true,
            monthly_days_remaining: null
        };
    }

    const remainingMs = dueTimestamp - Date.now();
    const expired = remainingMs <= 0;

    return {
        monthly_notice:
            expired || remainingMs <= MONTHLY_NOTICE_MS,

        monthly_expired: expired,

        monthly_required: expired,

        monthly_days_remaining: Math.max(
            0,
            Math.ceil(remainingMs / (24 * 60 * 60 * 1000))
        )
    };
}

/*
|--------------------------------------------------------------------------
| CURRENT BILLING
|--------------------------------------------------------------------------
*/

async function current(req, res) {
    try {
        if (isSuperAdmin(req)) {
            return res.json({
                success: true,
                required: false,
                super_admin: true,
                billing: null,
                monthly_notice: false,
                csrf_token: ensureCsrf(req)
            });
        }

        const uid = userId(req);
        const cid = companyId(req);

        if (uid <= 0 || cid <= 0) {
            return res.status(403).json({
                success: false,
                message: "Company information is missing."
            });
        }

        const [rows] = await db.execute(
            `
            SELECT
                s.id,
                s.company_id,
                s.user_id,
                s.billing_type,
                s.package_id,
                s.package_code,
                s.user_count,
                s.rate_per_user,
                s.amount,
                s.status,
                s.due_date,
                s.paid_at,
                s.created_at,
                s.updated_at,
                p.package_name
            FROM software_billing_notifications s
            LEFT JOIN software_packages p
                ON p.id = s.package_id
            WHERE s.user_id = ?
              AND s.company_id = ?
              AND s.status = 'unpaid'
            ORDER BY
                CASE
                    WHEN s.billing_type = 'registration' THEN 0
                    ELSE 1
                END,
                s.id DESC
            LIMIT 1
            `,
            [uid, cid]
        );

        const billing = rows.length ? rows[0] : null;
        const type = String(billing?.billing_type || "").toLowerCase();

        let required = Boolean(billing);
        let monthlyInfo = {
            monthly_notice: false,
            monthly_expired: false,
            monthly_required: false,
            monthly_days_remaining: null
        };

        if (type === "monthly") {
            monthlyInfo = getMonthlyInfo(billing);
            required = monthlyInfo.monthly_required;
        }

        return res.json({
            success: true,
            required,
            super_admin: false,
            billing,
            ...monthlyInfo,
            csrf_token: ensureCsrf(req)
        });

    } catch (error) {
        console.error("CURRENT BILLING ERROR:", error);

        return res.status(500).json({
            success: false,
            message: "Unable to load billing information."
        });
    }
}

/*
|--------------------------------------------------------------------------
| PAYMENT HISTORY
|--------------------------------------------------------------------------
*/

async function history(req, res) {
    try {
        const uid = userId(req);
        const cid = companyId(req);

        if (isSuperAdmin(req)) {
            const [rows] = await db.execute(
                `
                SELECT
                    p.*,
                    s.billing_type,
                    s.package_code,
                    u.username,
                    u.name,
                    u.fullname
                FROM software_billing_payments p
                LEFT JOIN software_billing_notifications s
                    ON s.id = p.billing_id
                LEFT JOIN users u
                    ON u.id = p.user_id
                ORDER BY p.id DESC
                `
            );

            return res.json({
                success: true,
                payments: rows
            });
        }

        if (uid <= 0 || cid <= 0) {
            return res.status(403).json({
                success: false,
                message: "Company information is missing."
            });
        }

        const [rows] = await db.execute(
            `
            SELECT
                p.*,
                s.billing_type,
                s.package_code
            FROM software_billing_payments p
            INNER JOIN software_billing_notifications s
                ON s.id = p.billing_id
            WHERE p.user_id = ?
              AND p.company_id = ?
            ORDER BY p.id DESC
            `,
            [uid, cid]
        );

        return res.json({
            success: true,
            payments: rows
        });

    } catch (error) {
        console.error("BILLING HISTORY ERROR:", error);

        return res.status(500).json({
            success: false,
            message: "Unable to load payment history."
        });
    }
}

/*
|--------------------------------------------------------------------------
| SUPER ADMIN BILLING LIST
|--------------------------------------------------------------------------
*/

async function adminList(req, res) {
    if (!isSuperAdmin(req)) {
        return res.status(403).json({
            success: false,
            message: "Super Admin access required."
        });
    }

    try {
        const [rows] = await db.execute(
            `
            SELECT
                s.*,
                COALESCE(
                    u.name,
                    u.username,
                    CONCAT('User #', s.user_id)
                ) AS user_name,
                u.username,
                u.email,
                u.mobile,
                p.package_name
            FROM software_billing_notifications s
            LEFT JOIN users u
                ON u.id = s.user_id
            LEFT JOIN software_packages p
                ON p.id = s.package_id
            ORDER BY
                CASE
                    WHEN s.status = 'unpaid' THEN 0
                    ELSE 1
                END,
                s.id DESC
            `
        );

        return res.json({
            success: true,
            billing: rows
        });

    } catch (error) {
        console.error("ADMIN BILLING LIST ERROR:", error);

        return res.status(500).json({
            success: false,
            message: "Unable to load software billing."
        });
    }
}

/*
|--------------------------------------------------------------------------
| MANUAL PAYMENT - SUPER ADMIN
|--------------------------------------------------------------------------
*/

async function manualPay(req, res) {
    let connection = null;

    try {
        if (isSuperAdmin(req)) {
            return res.status(403).json({
                success: false,
                message: "ISP Admin access required."
            });
        }

        if (!verifyCsrf(req)) {
            return res.status(403).json({
                success: false,
                message: "Invalid CSRF token.",
                csrf_token: ensureCsrf(req)
            });
        }

        const uid = userId(req);
        const cid = companyId(req);
        const billingId = Number(req.body.billing_id || 0);

        if (!uid || !cid || !Number.isInteger(billingId) || billingId <= 0) {
            return res.status(400).json({
                success: false,
                message: "Invalid billing information."
            });
        }

        const method = String(
            req.body.payment_method || req.body.method || "Other"
        ).trim().slice(0, 100);

        const reference = String(req.body.reference || "")
            .trim().slice(0, 150);

        const note = String(req.body.note || "")
            .trim().slice(0, 1000);

        connection = await db.getConnection();
        await connection.beginTransaction();

        const [billingRows] = await connection.execute(
            `
            SELECT id, company_id, user_id, amount, status
            FROM software_billing_notifications
            WHERE id = ?
              AND company_id = ?
              AND user_id = ?
            LIMIT 1
            FOR UPDATE
            `,
            [billingId, cid, uid]
        );

        if (!billingRows.length) {
            throw new Error("Billing record not found.");
        }

        const billing = billingRows[0];

        if (String(billing.status).toLowerCase() !== "unpaid") {
            throw new Error("This billing is not unpaid.");
        }

        const amount = Number(billing.amount || 0);

        if (!Number.isFinite(amount) || amount <= 0) {
            throw new Error("Invalid billing amount.");
        }

        const [pendingRows] = await connection.execute(
            `
            SELECT id
            FROM software_billing_payments
            WHERE billing_id = ?
              AND company_id = ?
              AND user_id = ?
              AND payment_mode = 'manual'
              AND status = 'pending'
            LIMIT 1
            FOR UPDATE
            `,
            [billing.id, cid, uid]
        );

        if (pendingRows.length) {
            throw new Error("A manual payment is already pending for this billing.");
        }

        const paymentNote =
            "Method: " + method + (note ? " | " + note : "");

        const [insertResult] = await connection.execute(
            `
            INSERT INTO software_billing_payments
            (
                billing_id, company_id, user_id,
                payment_mode, gateway, transaction_id,
                reference_no, amount, currency, status,
                payment_note, created_by, paid_at
            )
            VALUES (?, ?, ?, 'manual', NULL, NULL, ?, ?, 'BDT',
                    'pending', ?, ?, NULL)
            `,
            [
                billing.id,
                cid,
                uid,
                reference || null,
                amount,
                paymentNote,
                uid
            ]
        );

        await connection.commit();

        return res.json({
            success: true,
            message: "Manual payment submitted. Waiting for Super Admin approval.",
            billing_id: billing.id,
            payment_id: Number(insertResult.insertId),
            status: "pending"
        });

    } catch (error) {
        if (connection) {
            try {
                await connection.rollback();
            } catch (rollbackError) {
                console.error("MANUAL PAYMENT ROLLBACK ERROR:", rollbackError);
            }
        }

        console.error("MANUAL PAYMENT ERROR:", error);

        return res.status(400).json({
            success: false,
            message: error.message || "Payment submission failed."
        });

    } finally {
        if (connection) connection.release();
    }
}


async function pendingManualPayments(req, res) {
    try {
        if (!isSuperAdmin(req)) {
            return res.status(403).json({
                success: false,
                message: "Super Admin access required."
            });
        }

        const [rows] = await db.execute(
            `
            SELECT
                p.id,
                p.billing_id,
                p.company_id,
                p.user_id,
                p.payment_mode,
                p.reference_no,
                p.amount,
                p.currency,
                p.status,
                p.payment_note,
                p.created_at,
                s.billing_type,
                s.package_code,
                COALESCE(u.name, u.username, CONCAT('User #', p.user_id)) AS user_name
            FROM software_billing_payments p
            INNER JOIN software_billing_notifications s
                ON s.id = p.billing_id
               AND s.company_id = p.company_id
               AND s.user_id = p.user_id
            LEFT JOIN users u
                ON u.id = p.user_id
            WHERE p.payment_mode = 'manual'
              AND p.status = 'pending'
            ORDER BY p.created_at ASC, p.id ASC
            `
        );

        return res.json({
            success: true,
            rows
        });

    } catch (error) {
        console.error("PENDING MANUAL PAYMENTS ERROR:", error);

        return res.status(500).json({
            success: false,
            message: "Unable to load pending manual payments."
        });
    }
}


async function reviewManualPayment(req, res, decision) {
    let connection = null;

    try {
        if (!isSuperAdmin(req)) {
            return res.status(403).json({
                success: false,
                message: "Super Admin access required."
            });
        }

        if (!verifyCsrf(req)) {
            return res.status(403).json({
                success: false,
                message: "Invalid CSRF token.",
                csrf_token: ensureCsrf(req)
            });
        }

        if (decision !== "approve" && decision !== "reject") {
            return res.status(400).json({
                success: false,
                message: "Invalid payment decision."
            });
        }

        const paymentId = Number(
            req.params.id || req.body.payment_id || 0
        );

        if (!Number.isInteger(paymentId) || paymentId <= 0) {
            return res.status(400).json({
                success: false,
                message: "Invalid payment ID."
            });
        }

        connection = await db.getConnection();
        await connection.beginTransaction();

        const [paymentRows] = await connection.execute(
            `
            SELECT
                p.id,
                p.billing_id,
                p.company_id,
                p.user_id,
                p.status AS payment_status,
                s.status AS billing_status
            FROM software_billing_payments p
            INNER JOIN software_billing_notifications s
                ON s.id = p.billing_id
               AND s.company_id = p.company_id
               AND s.user_id = p.user_id
            WHERE p.id = ?
              AND p.payment_mode = 'manual'
            LIMIT 1
            FOR UPDATE
            `,
            [paymentId]
        );

        if (!paymentRows.length) {
            throw new Error("Manual payment not found.");
        }

        const payment = paymentRows[0];

        if (String(payment.payment_status).toLowerCase() !== "pending") {
            throw new Error("This payment has already been reviewed.");
        }

        if (decision === "approve") {
            if (String(payment.billing_status).toLowerCase() !== "unpaid") {
                throw new Error("Billing is not unpaid. Approval is not allowed.");
            }

            const [billingUpdate] = await connection.execute(
                `
                UPDATE software_billing_notifications
                SET status = 'paid',
                    paid_at = NOW(),
                    updated_at = NOW()
                WHERE id = ?
                  AND company_id = ?
                  AND user_id = ?
                  AND status = 'unpaid'
                LIMIT 1
                `,
                [
                    payment.billing_id,
                    payment.company_id,
                    payment.user_id
                ]
            );

            if (billingUpdate.affectedRows !== 1) {
                throw new Error("Billing could not be marked paid.");
            }

            const [invoiceUpdate] = await connection.execute(
                `
                UPDATE invoices
                SET status = 'paid',
                    paid_date = NOW()
                WHERE billing_id = ?
                  AND company_id = ?
                  AND user_id = ?
                  AND status = 'unpaid'
                `,
                [
                    payment.billing_id,
                    payment.company_id,
                    payment.user_id
                ]
            );

            if (invoiceUpdate.affectedRows < 1) {
                throw new Error(
                    "Software invoice not found or already paid. Approval cancelled."
                );
            }

            const [paymentUpdate] = await connection.execute(
                `
                UPDATE software_billing_payments
                SET status = 'paid',
                    paid_at = NOW(),
                    updated_at = NOW()
                WHERE id = ?
                  AND status = 'pending'
                LIMIT 1
                `,
                [paymentId]
            );

            if (paymentUpdate.affectedRows !== 1) {
                throw new Error("Payment approval could not be saved.");
            }

        } else {
            const [paymentUpdate] = await connection.execute(
                `
                UPDATE software_billing_payments
                SET status = 'rejected',
                    updated_at = NOW()
                WHERE id = ?
                  AND status = 'pending'
                LIMIT 1
                `,
                [paymentId]
            );

            if (paymentUpdate.affectedRows !== 1) {
                throw new Error("Payment rejection could not be saved.");
            }
        }

        await connection.commit();

        return res.json({
            success: true,
            message: decision === "approve"
                ? "Payment approved. Billing and invoice marked paid."
                : "Payment rejected. Billing remains unpaid."
        });

    } catch (error) {
        if (connection) {
            try {
                await connection.rollback();
            } catch (rollbackError) {
                console.error("PAYMENT REVIEW ROLLBACK ERROR:", rollbackError);
            }
        }

        console.error("MANUAL PAYMENT REVIEW ERROR:", error);

        return res.status(400).json({
            success: false,
            message: error.message || "Unable to review payment."
        });

    } finally {
        if (connection) {
            connection.release();
        }
    }
}

async function approveManualPayment(req, res) {
    return reviewManualPayment(req, res, "approve");
}


async function rejectManualPayment(req, res) {
    return reviewManualPayment(req, res, "reject");
}

/*
|--------------------------------------------------------------------------
| RECEIPT
|--------------------------------------------------------------------------
*/

async function receipt(req, res) {
    try {
        const billingId = Number(req.query.billing_id || 0);
        const paymentId = Number(req.query.payment_id || 0);

        if (
            !Number.isInteger(billingId) ||
            billingId <= 0 ||
            !Number.isInteger(paymentId) ||
            paymentId <= 0
        ) {
            return res.status(400).json({
                success: false,
                message: "Invalid receipt request."
            });
        }

        let rows;

        if (isSuperAdmin(req)) {
            [rows] = await db.execute(
                `
                SELECT
                    p.*,
                    s.billing_type,
                    s.package_code,
                    s.amount AS billing_amount,
                    s.status AS billing_status,
                    u.username,
                    u.name,
                    u.fullname,
                    u.email,
                    u.mobile,
                    u.company_id
                FROM software_billing_payments p
                INNER JOIN software_billing_notifications s
                    ON s.id = p.billing_id
                LEFT JOIN users u
                    ON u.id = p.user_id
                WHERE p.id = ?
                  AND p.billing_id = ?
                LIMIT 1
                `,
                [paymentId, billingId]
            );

        } else {
            const uid = userId(req);
            const cid = companyId(req);

            if (uid <= 0 || cid <= 0) {
                return res.status(403).json({
                    success: false,
                    message: "Company information is missing."
                });
            }

            [rows] = await db.execute(
                `
                SELECT
                    p.*,
                    s.billing_type,
                    s.package_code,
                    s.amount AS billing_amount,
                    s.status AS billing_status,
                    u.username,
                    u.name,
                    u.fullname,
                    u.email,
                    u.mobile,
                    u.company_id
                FROM software_billing_payments p
                INNER JOIN software_billing_notifications s
                    ON s.id = p.billing_id
                LEFT JOIN users u
                    ON u.id = p.user_id
                WHERE p.id = ?
                  AND p.billing_id = ?
                  AND p.user_id = ?
                  AND p.company_id = ?
                LIMIT 1
                `,
                [paymentId, billingId, uid, cid]
            );
        }

        if (!rows.length) {
            return res.status(404).json({
                success: false,
                message: "Receipt not found."
            });
        }

        return res.json({
            success: true,
            receipt: rows[0]
        });

    } catch (error) {
        console.error("RECEIPT ERROR:", error);

        return res.status(500).json({
            success: false,
            message: "Unable to load receipt."
        });
    }
}

/*
|--------------------------------------------------------------------------
| CSRF
|--------------------------------------------------------------------------
*/

async function csrf(req, res) {
    return res.json({
        success: true,
        csrf_token: ensureCsrf(req)
    });
}


/*
|--------------------------------------------------------------------------
| SOFTWARE PACKAGE UPGRADE
|--------------------------------------------------------------------------
*/

async function getAvailableUpgradePackages() {
    const [rows] = await db.execute(
        `SELECT id, package_code, package_name, customer_limit, monthly_fee
         FROM software_packages
         WHERE status = 'active'
           AND package_code IN ('AB-400','AB-800','AB-1200','AB-2000','AB-4000')
         ORDER BY FIELD(package_code,'AB-400','AB-800','AB-1200','AB-2000','AB-4000')`
    );
    return rows;
}

async function applySoftwarePackageUpgrade(connection, companyId, packageId) {
    const [packages] = await connection.execute(
        `SELECT id, package_code, package_name, customer_limit, monthly_fee
         FROM software_packages
         WHERE id = ? AND status = 'active'
           AND package_code IN ('AB-400','AB-800','AB-1200','AB-2000','AB-4000')
         LIMIT 1 FOR UPDATE`,
        [packageId]
    );
    if (!packages.length) throw new Error("নির্বাচিত প্যাকেজটি পাওয়া যায়নি।");
    const pkg = packages[0];

    const [billingRows] = await connection.execute(
        `SELECT id, user_id, status
         FROM software_billing_notifications
         WHERE company_id = ? AND billing_type = 'monthly'
           AND status IN ('paid','unpaid')
         ORDER BY id DESC LIMIT 1 FOR UPDATE`,
        [companyId]
    );
    if (!billingRows.length) throw new Error("এই ISP-এর বর্তমান Monthly Subscription পাওয়া যায়নি।");
    const billing = billingRows[0];

    const [countRows] = await connection.execute(
        "SELECT COUNT(*) AS total FROM customers WHERE company_id = ?",
        [companyId]
    );
    if (Number(countRows[0]?.total || 0) > Number(pkg.customer_limit)) {
        throw new Error("বর্তমান Customer সংখ্যা নির্বাচিত প্যাকেজের User Limit-এর চেয়ে বেশি।");
    }

    // Only an unpaid current bill may be repriced. Paid billing and invoice history stays untouched.
    if (String(billing.status).toLowerCase() === "unpaid") {
        await connection.execute(
            `UPDATE software_billing_notifications
             SET package_id = ?, package_code = ?, amount = ?, rate_per_user = ?
             WHERE id = ? AND status = 'unpaid'`,
            [pkg.id, pkg.package_code, Number(pkg.monthly_fee), Number(pkg.monthly_fee), billing.id]
        );
        await connection.execute(
            "UPDATE invoices SET amount = ? WHERE billing_id = ? AND status = 'unpaid'",
            [Number(pkg.monthly_fee), billing.id]
        );
    }

    await connection.execute(
        `INSERT INTO software_billing_settings
            (company_id, user_id, package_id, monthly_fee)
         VALUES (?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE
            package_id = VALUES(package_id),
            monthly_fee = VALUES(monthly_fee)`,
        [companyId, Number(billing.user_id), Number(pkg.id), Number(pkg.monthly_fee)]
    );
    await connection.execute(
        "UPDATE users SET package_id = ? WHERE id = ? AND company_id = ?",
        [Number(pkg.id), Number(billing.user_id), Number(companyId)]
    );

    return { billing, package: pkg };
}

async function upgradeOptions(req, res) {
    try {
        const adminMode = isSuperAdmin(req);
        const cid = companyId(req);
        const uid = userId(req);
        if (!adminMode && (!cid || !uid)) return res.status(403).json({ success: false, message: "Company information is missing." });

        const [currentRows] = await db.execute(
            `SELECT COALESCE(bs.package_id, s.package_id) AS package_id,
                    COALESCE(cp.package_code, s.package_code) AS package_code,
                    cp.package_name, cp.customer_limit, cp.monthly_fee
             FROM software_billing_notifications s
             LEFT JOIN software_billing_settings bs
               ON bs.company_id = s.company_id AND bs.user_id = s.user_id
             LEFT JOIN software_packages cp ON cp.id = COALESCE(bs.package_id, s.package_id)
             WHERE s.company_id = ? AND s.user_id = ? AND s.billing_type = 'monthly'
               AND s.status IN ('paid','unpaid')
             ORDER BY s.id DESC LIMIT 1`,
            [cid, uid]
        );
        const [countRows] = adminMode
            ? [[{ total: 0 }]]
            : await db.execute(
                "SELECT COUNT(*) AS total FROM customers WHERE company_id = ?",
                [cid]
            );
        const [pendingRows] = adminMode
            ? [[]]
            : await db.execute(
                "SELECT id FROM software_package_upgrade_requests WHERE company_id = ? AND status = 'pending' LIMIT 1",
                [cid]
            );
        return res.json({
            success: true,
            super_admin: adminMode,
            current: currentRows[0] || null,
            customer_count: Number(countRows[0]?.total || 0),
            packages: await getAvailableUpgradePackages(),
            pending_request: pendingRows.length > 0
        });
    } catch (error) {
        console.error("PACKAGE UPGRADE OPTIONS ERROR:", error);
        return res.status(500).json({ success: false, message: "প্যাকেজ তথ্য লোড করা যায়নি।" });
    }
}

async function requestPackageUpgrade(req, res) {
    let connection;
    try {
        if (isSuperAdmin(req)) return res.status(403).json({ success: false, message: "ISP Admin access required." });
        if (!verifyCsrf(req)) return res.status(403).json({ success: false, message: "Invalid CSRF token.", csrf_token: ensureCsrf(req) });
        const cid = companyId(req), uid = userId(req);
        const packageId = Number(req.body.package_id || 0);
        const note = String(req.body.note || "").trim().slice(0, 500);
        if (!cid || !uid || !Number.isInteger(packageId) || packageId <= 0) {
            return res.status(400).json({ success: false, message: "সঠিক প্যাকেজ নির্বাচন করুন।" });
        }
        connection = await db.getConnection();
        await connection.beginTransaction();
        const [currentRows] = await connection.execute(
            `SELECT COALESCE(
                (SELECT bs.package_id FROM software_billing_settings bs
                 WHERE bs.company_id = s.company_id AND bs.user_id = s.user_id LIMIT 1),
                s.package_id
             ) AS package_id
             FROM software_billing_notifications s
             WHERE s.company_id = ? AND s.user_id = ? AND s.billing_type = 'monthly'
               AND s.status IN ('paid','unpaid') ORDER BY s.id DESC LIMIT 1 FOR UPDATE`,
            [cid, uid]
        );
        if (!currentRows.length) throw new Error("বর্তমান Subscription পাওয়া যায়নি।");
        const [pkgRows] = await connection.execute(
            "SELECT id, customer_limit FROM software_packages WHERE id = ? AND status = 'active' LIMIT 1",
            [packageId]
        );
        if (!pkgRows.length) throw new Error("নির্বাচিত প্যাকেজ পাওয়া যায়নি।");
        const [oldRows] = await connection.execute(
            "SELECT customer_limit FROM software_packages WHERE id = ? LIMIT 1",
            [Number(currentRows[0].package_id || 0)]
        );
        const [countRows] = await connection.execute(
            "SELECT COUNT(*) AS total FROM customers WHERE company_id = ?",
            [cid]
        );
        const oldLimit = Number(oldRows[0]?.customer_limit || 0);
        const targetLimit = Number(pkgRows[0].customer_limit || 0);
        const customerCount = Number(countRows[0]?.total || 0);
        const [availableRows] = await connection.execute(
            "SELECT MAX(customer_limit) AS max_limit FROM software_packages WHERE status = 'active' AND package_code IN ('AB-400','AB-800','AB-1200','AB-2000','AB-4000')"
        );
        const legacyPackage = oldLimit > Number(availableRows[0]?.max_limit || 0);
        if (
            (legacyPackage && targetLimit < customerCount) ||
            (!legacyPackage && targetLimit <= oldLimit)
        ) {
            throw new Error(legacyPackage
                ? "নতুন প্যাকেজের User Limit বর্তমান Customer সংখ্যার চেয়ে কম হতে পারবে না।"
                : "শুধু বড় প্যাকেজে Upgrade Request করা যাবে।");
        }
        const [pending] = await connection.execute(
            "SELECT id FROM software_package_upgrade_requests WHERE company_id = ? AND status = 'pending' LIMIT 1 FOR UPDATE",
            [cid]
        );
        if (pending.length) throw new Error("আপনার একটি Upgrade Request ইতিমধ্যে Pending আছে।");
        const [result] = await connection.execute(
            `INSERT INTO software_package_upgrade_requests
             (company_id, user_id, current_package_id, requested_package_id, request_note)
             VALUES (?, ?, ?, ?, ?)`,
            [cid, uid, currentRows[0].package_id, packageId, note || null]
        );
        await connection.commit();
        return res.status(201).json({ success: true, request_id: Number(result.insertId), message: "প্যাকেজ Upgrade Request Super Admin-এর কাছে পাঠানো হয়েছে।" });
    } catch (error) {
        if (connection) try { await connection.rollback(); } catch (_) {}
        return res.status(400).json({ success: false, message: error.message || "Upgrade Request পাঠানো যায়নি।" });
    } finally {
        if (connection) connection.release();
    }
}

async function adminUpgradeRequests(req, res) {
    if (!isSuperAdmin(req)) return res.status(403).json({ success: false, message: "Super Admin access required." });
    try {
        const [rows] = await db.execute(
            `SELECT r.*, u.username, u.name, u.fullname, u.mobile, u.email,
                    cp.package_name AS current_package_name,
                    np.package_name AS requested_package_name,
                    np.customer_limit AS requested_customer_limit,
                    np.monthly_fee AS requested_monthly_fee
             FROM software_package_upgrade_requests r
             LEFT JOIN users u ON u.id = r.user_id
             LEFT JOIN software_packages cp ON cp.id = r.current_package_id
             INNER JOIN software_packages np ON np.id = r.requested_package_id
             ORDER BY CASE WHEN r.status = 'pending' THEN 0 ELSE 1 END, r.id DESC
             LIMIT 300`
        );
        return res.json({ success: true, requests: rows });
    } catch (error) {
        console.error("ADMIN PACKAGE UPGRADE REQUESTS ERROR:", error);
        return res.status(500).json({ success: false, message: "Upgrade Request লোড করা যায়নি।" });
    }
}

async function reviewPackageUpgrade(req, res) {
    if (!isSuperAdmin(req)) return res.status(403).json({ success: false, message: "Super Admin access required." });
    let connection;
    try {
        if (!verifyCsrf(req)) return res.status(403).json({ success: false, message: "Invalid CSRF token.", csrf_token: ensureCsrf(req) });
        const id = Number(req.params.id || 0);
        const action = String(req.body.action || "").toLowerCase();
        const note = String(req.body.note || "").trim().slice(0, 500);
        if (!id || !["approve", "reject"].includes(action)) return res.status(400).json({ success: false, message: "Invalid request." });
        connection = await db.getConnection();
        await connection.beginTransaction();
        const [rows] = await connection.execute(
            "SELECT * FROM software_package_upgrade_requests WHERE id = ? LIMIT 1 FOR UPDATE",
            [id]
        );
        if (!rows.length) throw new Error("Upgrade Request পাওয়া যায়নি।");
        const request = rows[0];
        if (request.status !== "pending") throw new Error("এই Request ইতিমধ্যে Review করা হয়েছে।");
        if (action === "approve") {
            await applySoftwarePackageUpgrade(connection, Number(request.company_id), Number(request.requested_package_id));
        }
        await connection.execute(
            `UPDATE software_package_upgrade_requests
             SET status = ?, review_note = ?, reviewed_by = ?, reviewed_at = NOW()
             WHERE id = ?`,
            [action === "approve" ? "approved" : "rejected", note || null, userId(req), id]
        );
        await connection.commit();
        return res.json({ success: true, message: action === "approve" ? "প্যাকেজ Upgrade অনুমোদন করা হয়েছে।" : "Upgrade Request বাতিল করা হয়েছে।" });
    } catch (error) {
        if (connection) try { await connection.rollback(); } catch (_) {}
        return res.status(400).json({ success: false, message: error.message || "Request Review করা যায়নি।" });
    } finally {
        if (connection) connection.release();
    }
}

async function adminDirectUpgrade(req, res) {
    if (!isSuperAdmin(req)) return res.status(403).json({ success: false, message: "Super Admin access required." });
    let connection;
    try {
        if (!verifyCsrf(req)) return res.status(403).json({ success: false, message: "Invalid CSRF token.", csrf_token: ensureCsrf(req) });
        const cid = Number(req.params.companyId || 0);
        const packageId = Number(req.body.package_id || 0);
        if (!cid || !packageId) return res.status(400).json({ success: false, message: "ISP এবং প্যাকেজ নির্বাচন করুন।" });
        connection = await db.getConnection();
        await connection.beginTransaction();
        await applySoftwarePackageUpgrade(connection, cid, packageId);
        await connection.commit();
        return res.json({ success: true, message: "ISP-এর Software Package Upgrade করা হয়েছে।" });
    } catch (error) {
        if (connection) try { await connection.rollback(); } catch (_) {}
        return res.status(400).json({ success: false, message: error.message || "প্যাকেজ Upgrade করা যায়নি।" });
    } finally {
        if (connection) connection.release();
    }
}

module.exports = {
    current,
    history,
    adminList,
    manualPay,
    pendingManualPayments,
    approveManualPayment,
    rejectManualPayment,
    receipt,
    csrf,
    upgradeOptions,
    requestPackageUpgrade,
    adminUpgradeRequests,
    reviewPackageUpgrade,
    adminDirectUpgrade
};
