"use strict";

const express = require("express");
const router = express.Router();

const path = require("path");
const db = require("../../config/database");
const { requireAuth } = require("../../middleware/auth");

router.use(requireAuth);

/*
|--------------------------------------------------------------------------
| PERMISSIONS
|--------------------------------------------------------------------------
|
| Admin (company owner) sees everything.
| Manager / Collector / Employee / Staff see only the dashboard blocks that
| match the permissions ticked on the Manager / Collector Add / Edit page
| (stored in user_permissions; see DASHBOARD_FROM_KEYS below).
|
| Keys (put these as checkboxes on the staff add page):
|
|   dashboard.customers          customer cards (total, active, paid ...)
|   dashboard.collection         expected/collection circle + collection cards
|   dashboard.finance            connection fee, discount, expenditure, salary, balance
|   dashboard.mikrotik           MikroTik monitoring (online / offline)
|   dashboard.chart              collection chart
|   dashboard.admin_summary      "Admin" block
|   dashboard.collector_summary  "Collector" block
|
*/

const ALL_PERMISSIONS = [
    "dashboard.customers",
    "dashboard.collection",
    "dashboard.finance",
    "dashboard.mikrotik",
    "dashboard.chart",
    "dashboard.admin_summary",
    "dashboard.collector_summary"
];

const ADMIN_ROLES = ["superadmin", "admin", "companyadmin", "owner"];

/* used ONLY when the user_permissions table cannot be read */
const ROLE_DEFAULTS = {
    manager: [
        "dashboard.customers",
        "dashboard.collection",
        "dashboard.finance",
        "dashboard.mikrotik",
        "dashboard.chart"
    ],
    collector: [
        "dashboard.customers",
        "dashboard.collection"
    ],
    employee: ["dashboard.customers"],
    staff: ["dashboard.customers"]
};

/*
|--------------------------------------------------------------------------
| Helpers
|--------------------------------------------------------------------------
*/

function toNumber(value) {
    const n = Number(value);
    return Number.isFinite(n) ? n : 0;
}

function clamp(value, min, max) {
    return Math.min(Math.max(value, min), max);
}

function normalizeRows(result) {
    if (Array.isArray(result) && Array.isArray(result[0])) return result[0];
    if (Array.isArray(result)) return result;
    return [];
}

async function query(sql, params = []) {
    try {
        return normalizeRows(await db.query(sql, params));
    } catch (error) {
        console.error("[Dashboard SQL ERROR]", error.message);
        console.error(sql);
        throw error;
    }
}

/* optional data: a missing table/column must not break the whole dashboard */
async function safeQuery(sql, params = [], fallback = []) {
    try {
        return normalizeRows(await db.query(sql, params));
    } catch (error) {
        console.warn("[Dashboard] optional query skipped:", error.message);
        return fallback;
    }
}

/*
 * Staff (manager / collector / staff / employee) এর Permission আসে user_permissions
 * টেবিল থেকে (Manager ও Collector পেইজে যা টিক দেওয়া হয়)। নিচের তালিকা বলে
 * কোন Permission থাকলে কোন Dashboard ব্লক দেখাবে (যেকোনো একটা থাকলেই চলবে)।
 *
 * dashboard.mikrotik ও dashboard.admin_summary শুধু Admin দেখবে।
 */
const DASHBOARD_FROM_KEYS = {
    "dashboard.customers": [
        "customer_list", "customer_add", "customer_edit", "customer_delete",
        "customer_activate", "customer_deactivate", "customer_invoice"
    ],
    "dashboard.collection": ["dashboard_collection_data"],
    "dashboard.chart": ["dashboard_collection_data"],
    "dashboard.collector_summary": ["dashboard_collection_data", "view_collector_report"],
    "dashboard.finance": [
        "expenditure", "expenditure_update", "expenditure_delete",
        "connection_fee", "bill_discount", "staff_salary"
    ]
};

function dashboardFromGranted(granted) {
    const have = new Set(granted);
    const out = new Set();

    for (const [block, keys] of Object.entries(DASHBOARD_FROM_KEYS)) {
        if (keys.some(k => have.has(k))) out.add(block);
    }

    return out;
}

async function resolvePermissions(req, userId, role) {
    if (ADMIN_ROLES.includes(role)) {
        return new Set(ALL_PERMISSIONS);
    }

    const companyId = Number(req.session.company_id || req.session.companyId || 0);

    /* null = টেবিল পড়া যায়নি (তখন role-এর ডিফল্ট); [] = কোনো Permission নেই (কিছুই দেখাবে না) */
    const rows = await safeQuery(
        "SELECT permission_key FROM user_permissions WHERE user_id = ? AND company_id = ? AND allowed = 1",
        [userId, companyId],
        null
    );

    if (rows === null) {
        return new Set(
            (ROLE_DEFAULTS[role] || ["dashboard.customers"]).filter(p => ALL_PERMISSIONS.includes(p))
        );
    }

    return dashboardFromGranted(rows.map(r => String(r.permission_key)));
}

async function getContext(req) {
    const userId = Number(req.session.user_id || req.session.userId || 0);

    if (!Number.isInteger(userId) || userId <= 0) {
        return { invalid: true, userId: 0, companyId: 0, role: "", isSuperAdmin: false, permissions: new Set() };
    }

    const [users] = await db.execute(
        "SELECT id, company_id, role, status FROM users WHERE id = ? LIMIT 1",
        [userId]
    );

    if (!users.length || String(users[0].status || "").toLowerCase() !== "active") {
        await new Promise(resolve => req.session.destroy(() => resolve()));
        return { invalid: true, userId, companyId: 0, role: "", isSuperAdmin: false, permissions: new Set() };
    }

    const user = users[0];
    const companyId = Number(user.company_id || 0);
    const role = String(user.role || "").trim().toLowerCase().replace(/[\s_-]+/g, "");
    const sessionChanged =
        String(req.session.role || "") !== String(user.role || "") ||
        Number(req.session.company_id || 0) !== companyId;

    req.session.role = user.role;
    req.session.company_id = user.company_id;

    if (sessionChanged) {
        await new Promise((resolve, reject) => {
            req.session.save(error => error ? reject(error) : resolve());
        });
    }

    return {
        userId,
        companyId,
        role,
        isSuperAdmin: role === "superadmin",
        permissions: await resolvePermissions(req, userId, role)
    };
}

function parseMonth(value) {
    const m = /^(\d{4})-(\d{1,2})$/.exec(String(value || ""));
    const now = new Date();

    let year = now.getFullYear();
    let month = now.getMonth() + 1;

    if (m) {
        const y = Number(m[1]);
        const mo = Number(m[2]);

        if (y >= 2000 && y <= 2100 && mo >= 1 && mo <= 12) {
            year = y;
            month = mo;
        }
    }

    return { year, month };
}

/*
|--------------------------------------------------------------------------
| HTML
|--------------------------------------------------------------------------
*/

router.get("/", (req, res) => {
    res.sendFile("dashboard/dashboard.html", {
        root: path.join(__dirname, "..", "views")
    });
});

/*
|--------------------------------------------------------------------------
| DATA
|--------------------------------------------------------------------------
*/

router.get("/data", async (req, res) => {
    try {
        const ctx = await getContext(req);
        if (ctx.invalid) {
            return res.status(401).json({
                success: false,
                message: "Your session is no longer valid. Please log in again."
            });
        }
        const can = key => ctx.permissions.has(key);

        /* -------------------- SUPER ADMIN -------------------- */

        if (ctx.isSuperAdmin) {
            const [
                registeredUsers, activeUsers, registrationInvoices,
                paidRegistration, unpaidRegistration, registrationAmounts
            ] = await Promise.all([
                query(`SELECT COUNT(*) AS total FROM users`),
                query(`SELECT COUNT(*) AS total FROM users WHERE status = 'active'`),
                query(`SELECT COUNT(*) AS total FROM software_billing_notifications WHERE billing_type = 'registration'`),
                query(`SELECT COUNT(*) AS total FROM software_billing_notifications WHERE billing_type = 'registration' AND status = 'paid'`),
                query(`SELECT COUNT(*) AS total FROM software_billing_notifications WHERE billing_type = 'registration' AND status <> 'paid'`),
                query(`
                    SELECT
                        COALESCE(SUM(CASE WHEN billing_type = 'registration' THEN amount ELSE 0 END), 0) AS total_amount,
                        COALESCE(SUM(CASE WHEN billing_type = 'registration' AND status = 'paid' THEN amount ELSE 0 END), 0) AS paid_amount,
                        COALESCE(SUM(CASE WHEN billing_type = 'registration' AND status <> 'paid' THEN amount ELSE 0 END), 0) AS unpaid_amount
                    FROM software_billing_notifications
                `)
            ]);

            const amount = registrationAmounts[0] || {};

            return res.json({
                success: true,
                type: "super_admin",
                registered_users: toNumber(registeredUsers[0]?.total),
                active_users: toNumber(activeUsers[0]?.total),
                registration_invoices: toNumber(registrationInvoices[0]?.total),
                paid_registration: toNumber(paidRegistration[0]?.total),
                unpaid_registration: toNumber(unpaidRegistration[0]?.total),
                registration_collection: toNumber(amount.total_amount),
                registration_paid_amount: toNumber(amount.paid_amount),
                registration_unpaid_amount: toNumber(amount.unpaid_amount),
                software_payments: 0
            });
        }

        /* -------------------- COMPANY -------------------- */

        if (!ctx.companyId || !ctx.userId) {
            return res.status(403).json({
                success: false,
                message: "Company context is missing."
            });
        }

        const { year, month } = parseMonth(req.query.month);
        const companyId = ctx.companyId;

        const out = {
            success: true,
            type: "company",
            role: ctx.role,
            permissions: Array.from(ctx.permissions),
            month: `${year}-${String(month).padStart(2, "0")}`,
            year,
            month_number: month
        };

        const needCustomers =
            can("dashboard.customers") ||
            can("dashboard.collection") ||
            can("dashboard.finance") ||
            can("dashboard.admin_summary") ||
            can("dashboard.collector_summary");

        /* ---------- per-customer rows (all customer / collection cards) ---------- */

        let totals = null;

        if (needCustomers) {
            const sqlWith = `
                SELECT
                    c.status,
                    c.payment_status,
                    COALESCE(NULLIF(c.monthly_bill, 0), mp.price, 0) AS bill,
                    c.promise_date,
                    c.billing_cycle,
                    c.created_at,
                    p.paid_amount,
                    (p.customer_id IS NOT NULL) AS paid
                FROM customers c
                LEFT JOIN (
                    SELECT customer_id, SUM(amount) AS paid_amount
                    FROM payments
                    WHERE company_id = ?
                      AND MONTH(payment_date) = ?
                      AND YEAR(payment_date) = ?
                      AND deleted_at IS NULL
                    GROUP BY customer_id
                ) p ON p.customer_id = c.id
                LEFT JOIN mikrotik_packages mp
                    ON mp.id = c.package_id AND mp.company_id = c.company_id
                WHERE c.company_id = ?
                  AND c.deleted_at IS NULL
            `;

            const params = [companyId, month, year, companyId];

            let rows;

            try {
                rows = await query(sqlWith, params);
            } catch (e) {
                /* customers.created_at missing -> "New Customer" shows 0 */
                rows = await query(
                    sqlWith.replace("c.created_at,", "NULL AS created_at,"),
                    params
                );
            }

            const now = new Date();

            const blank = () => ({
                total: 0, active: 0, paid: 0, unpaid: 0,
                expired: 0, inactive: 0, free: 0,
                a_active: 0, a_paid: 0, a_unpaid: 0, a_expired: 0, a_inactive: 0,
                collected: 0
            });

            const all = blank();
            const fresh = blank();

            for (const r of rows) {
                const bill = toNumber(r.bill);
                const isActive = String(r.status || "") === "Active";
                const isPaid = String(r.payment_status || "").trim().toLowerCase() === "paid" || Number(r.paid) === 1;
                const paidAmount = toNumber(r.paid_amount);
                /* expired = status is "Expired", OR still Active but the promise date has passed */
                const statusText = String(r.status || "").trim().toLowerCase();
                const isExpired = computeExpired(r);
                const isFree = bill === 0;

                const created = r.created_at ? new Date(r.created_at) : null;
                const isNew =
                    created &&
                    created.getFullYear() === year &&
                    created.getMonth() + 1 === month;

                const bucket = (b) => {
                    b.total += 1;
                    if (isActive) { b.active += 1; b.a_active += bill; }
                    if (statusText === "inactive") { b.inactive += 1; b.a_inactive += bill; }
                    if (isPaid) { b.paid += 1; b.a_paid += paidAmount; b.collected += paidAmount; }
                    else { b.unpaid += 1; b.a_unpaid += bill; }
                    if (isExpired) { b.expired += 1; b.a_expired += bill; }
                    if (isFree) b.free += 1;
                };

                bucket(all);
                if (isNew) bucket(fresh);

                all.bill = (all.bill || 0) + bill;
            }

            totals = { all, fresh, totalBill: all.bill || 0 };
        }

        /* ---------- customers block ---------- */

        if (can("dashboard.customers") && totals) {
            out.customers = {
                counts: {
                    total: totals.all.total,
                    active: totals.all.active,
                    paid: totals.all.paid,
                    unpaid: totals.all.unpaid,
                    expired: totals.all.expired,
                    inactive: totals.all.inactive,
                    free: totals.all.free
                },
                new_counts: {
                    total: totals.fresh.total,
                    active: totals.fresh.active,
                    paid: totals.fresh.paid,
                    unpaid: totals.fresh.unpaid,
                    expired: totals.fresh.expired,
                    inactive: totals.fresh.inactive
                },
                ...(
                    !(ADMIN_ROLES.includes(ctx.role) || ctx.role === "manager")
                        ? {}
                        : {
                            amounts: {
                                active: totals.all.a_active,
                                paid: totals.all.a_paid,
                                unpaid: totals.all.a_unpaid,
                                expired: totals.all.a_expired,
                                inactive: totals.all.a_inactive
                            },
                            new_amounts: {
                                active: totals.fresh.a_active,
                                paid: totals.fresh.a_paid,
                                unpaid: totals.fresh.a_unpaid,
                                expired: totals.fresh.a_expired,
                                inactive: totals.fresh.a_inactive
                            }
                        }
                )
            };
        }

        /* ---------- shared money numbers ---------- */

        const needMoney =
            can("dashboard.collection") ||
            can("dashboard.finance") ||
            can("dashboard.admin_summary") ||
            can("dashboard.collector_summary");

        let money = null;

        if (needMoney) {
            const expenditureWhere = ADMIN_ROLES.includes(ctx.role)
                ? "company_id = ?"
                : "company_id = ? AND created_by = ?";
            const expenditureParams = ADMIN_ROLES.includes(ctx.role)
                ? [companyId]
                : [companyId, ctx.userId];

            const [
                paymentRows, todayRows, feeRows, todayFeeRows,
                expenseRows, todayExpenseRows, discountRows, todayDiscountRows
            ] = await Promise.all([
                query(`
                    SELECT COALESCE(SUM(amount), 0) AS v
                    FROM payments
                    WHERE company_id = ? AND MONTH(payment_date) = ? AND YEAR(payment_date) = ? AND deleted_at IS NULL
                `, [companyId, month, year]),

                query(`
                    SELECT COALESCE(SUM(amount), 0) AS v
                    FROM payments
                    WHERE company_id = ? AND DATE(payment_date) = CURDATE() AND deleted_at IS NULL
                `, [companyId]),

                safeQuery(`
                    SELECT COALESCE(SUM(connection_fee), 0) AS v
                    FROM customers
                    WHERE company_id = ? AND deleted_at IS NULL
                      AND YEAR(created_at) = ? AND MONTH(created_at) = ?
                `, [companyId, year, month]),

                safeQuery(`
                    SELECT COALESCE(SUM(connection_fee), 0) AS v
                    FROM customers
                    WHERE company_id = ? AND deleted_at IS NULL AND DATE(created_at) = CURDATE()
                `, [companyId]),

                safeQuery(`SELECT COALESCE(SUM(amount), 0) AS v FROM expenditures WHERE ${expenditureWhere}`, expenditureParams),

                safeQuery(`
                    SELECT COALESCE(SUM(amount), 0) AS v
                    FROM expenditures
                    WHERE ${expenditureWhere} AND DATE(created_at) = CURDATE()
                `, expenditureParams),

                safeQuery(`
                    SELECT COALESCE(SUM(discount), 0) AS v
                    FROM payments
                    WHERE company_id = ? AND MONTH(payment_date) = ? AND YEAR(payment_date) = ? AND deleted_at IS NULL
                `, [companyId, month, year]),

                safeQuery(`
                    SELECT COALESCE(SUM(discount), 0) AS v
                    FROM payments
                    WHERE company_id = ? AND DATE(payment_date) = CURDATE() AND deleted_at IS NULL
                `, [companyId])
            ]);

            money = {
                collection: toNumber(paymentRows[0]?.v),
                today: toNumber(todayRows[0]?.v),
                connFee: toNumber(feeRows[0]?.v),
                todayConnFee: toNumber(todayFeeRows[0]?.v),
                expenditure: toNumber(expenseRows[0]?.v),
                todayExpenditure: toNumber(todayExpenseRows[0]?.v),
                discount: toNumber(discountRows[0]?.v),
                todayDiscount: toNumber(todayDiscountRows[0]?.v),
                salary: 0
            };

            money.balance = money.collection - money.expenditure - money.salary;
        }

        /* ---------- collection block ---------- */

        if (can("dashboard.collection") && money && totals) {
            const expected = totals.totalBill;

            out.collection = {
                expected,
                collection: money.collection,
                percent: expected > 0 ? clamp((money.collection / expected) * 100, 0, 100) : 0,
                paid_count: totals.all.paid,
                new_paid_count: totals.fresh.paid,
                new_paid_amount: totals.fresh.collected,
                bill_and_fee: expected + money.connFee,
                today: money.today
            };
        }

        /* ---------- finance block ---------- */

        if (can("dashboard.finance") && money) {
            out.finance = {
                connection_fee: money.connFee,
                today_connection_fee: money.todayConnFee,
                discount: money.discount,
                today_discount: money.todayDiscount,
                expenditure: money.expenditure,
                today_expenditure: money.todayExpenditure
            };

            if (ADMIN_ROLES.includes(ctx.role)) {
                out.finance.salary = money.salary;
                out.finance.balance = money.balance;
            }
        }

        /* ---------- mikrotik ---------- */

        if (can("dashboard.mikrotik")) {
            const [routerTotal, routerRow] = await Promise.all([
                query(`SELECT COUNT(*) AS total FROM mikrotik_servers WHERE company_id = ?`, [companyId]),
                query(`SELECT id, name FROM mikrotik_servers WHERE company_id = ? ORDER BY id ASC LIMIT 1`, [companyId])
            ]);

            out.mikrotik = {
                total: toNumber(routerTotal[0]?.total),
                router_id: routerRow[0] ? Number(routerRow[0].id) : null,
                router_name: routerRow[0] ? routerRow[0].name : null
            };
        }

        /* ---------- chart: collector list ---------- */

        if (can("dashboard.chart")) {
            out.collectors = (await safeQuery(
                `SELECT id, name FROM users WHERE company_id = ? AND role = 'collector' ORDER BY name ASC`,
                [companyId]
            )).map(r => ({ id: Number(r.id), name: r.name }));
        }

        /* ---------- admin summary ---------- */

        if (can("dashboard.admin_summary") && money) {
            out.admin = {
                collection: money.collection,
                today_collection: money.today,
                connection_fee: money.connFee,
                today_connection_fee: money.todayConnFee,
                expenditure: money.expenditure,
                discount: money.discount,
                today_discount: money.todayDiscount,
                salary: money.salary,
                deposit: 0,
                balance: money.balance,
                messages: { masking: 0, non_masking: 0, fixed: 0 }
            };
        }

        /* ---------- collector summary ---------- */

        if (can("dashboard.collector_summary") && money) {
            const collectorCount = await safeQuery(
                `SELECT COUNT(*) AS total FROM users WHERE company_id = ? AND role = 'collector'`,
                [companyId]
            );

            out.collector = {
                total: toNumber(collectorCount[0]?.total),
                today_collection: money.today,
                connection_fee: 0,
                deposit: 0,
                expenditure: 0,
                balance: 0
            };
        }

        /* ---------- software billing (admin only) ---------- */

        if (ADMIN_ROLES.includes(ctx.role)) {
            const billing = await safeQuery(`
                SELECT id, amount, status, due_date, NULL AS message
                FROM software_billing_notifications
                WHERE company_id = ? AND (user_id = ? OR user_id IS NULL)
                ORDER BY CASE WHEN status <> 'paid' THEN 0 ELSE 1 END, due_date ASC, id DESC
                LIMIT 1
            `, [companyId, ctx.userId]);

            const software = billing[0] || null;

            out.pending_billing = software
                ? {
                    id: Number(software.id),
                    amount: toNumber(software.amount),
                    status: software.status,
                    due_date: software.due_date,
                    invoice_date: null,
                    message: software.message || ""
                }
                : null;
        }

        return res.json(out);

    } catch (error) {
        console.error("[Dashboard] Data error:", error);

        return res.status(500).json({
            success: false,
            message: "Failed to load dashboard data."
        });
    }
});

/*
|--------------------------------------------------------------------------
| CHART  (daily amount / bill count of one month)
|--------------------------------------------------------------------------
*/

/*
|--------------------------------------------------------------------------
| CUSTOMER LIST  (popup that opens when a dashboard card number is clicked)
|--------------------------------------------------------------------------
| GET /api/dashboard/customers?type=total|active|paid|unpaid|expired|inactive|free|discount&month=YYYY-MM
|
| customers table-er column nam onek project-e alada hoy, tai pick() ekadhik
| nam try kore. Tomar column nam alada hole ekhane CANDIDATES-e jog koro.
*/

const LIST_TITLES = {
    total: "Customers",
    active: "Active Customer",
    paid: "Paid Customer",
    unpaid: "Unpaid Customer",
    expired: "Expired Customer",
    inactive: "Inactive Customer",
    free: "Free Customer",
    discount: "Discount Customer"
};

const CANDIDATES = {
    name: ["name", "full_name", "customer_name"],
    sub: ["father_name", "nick_name", "nickname", "guardian_name"],
    username: ["pppoe_username", "username", "pppoe_user", "user_name"],
    type: ["connection_type", "service_type", "type"],
    mobile: ["phone", "mobile", "mobile_number", "contact_number"],
    address: ["address", "village", "area_name", "location"],
    package: ["package_name", "package", "profile", "profile_name"],
    balance: ["balance", "advance_balance", "advance", "wallet"],
    expire: ["expire_date", "expiry_date", "expired_at", "due_date", "next_due_date", "billing_date"]
};

function pick(row, keys) {
    for (const k of keys) {
        if (row[k] !== undefined && row[k] !== null && String(row[k]).trim() !== "") return row[k];
    }
    return null;
}

/* calendar-day difference in Asia/Dhaka, same as the Customers page */
function dayDiff(value) {
    const d = new Date(value);
    if (Number.isNaN(d.getTime())) return null;
    const ymd = x => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Dhaka" }).format(x).split("-").map(Number);
    const [a, b, c] = ymd(new Date());
    const [y, m, dd] = ymd(d);
    return Math.round((Date.UTC(y, m - 1, dd) - Date.UTC(a, b - 1, c)) / 86400000);
}

/*
 * Expired = ONLY customers whose status is "Expired" in the database.
 * That status is set when the customer is really moved to the MikroTik block
 * profile (auto-expire job or Bulk status). A passed date alone is not expired.
 */
function computeExpired(r) {
    return String(r.status || "").trim().toLowerCase() === "expired";
}

function asIso(value) {
    if (!value) return null;
    const d = new Date(value);
    return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

router.get("/customers", async (req, res) => {
    try {
        const ctx = await getContext(req);
        if (ctx.invalid) {
            return res.status(401).json({
                success: false,
                message: "Your session is no longer valid. Please log in again."
            });
        }

        if (ctx.isSuperAdmin || !ctx.companyId || !ctx.permissions.has("dashboard.customers")) {
            return res.status(403).json({ success: false, message: "You do not have permission to view this list." });
        }

        const type = Object.prototype.hasOwnProperty.call(LIST_TITLES, req.query.type) ? req.query.type : "total";
        const { year, month } = parseMonth(req.query.month);

        const buildSql = withDiscount => `
            SELECT
                c.*,
                COALESCE(NULLIF(c.monthly_bill, 0), mp.price, 0) AS display_bill,
                COALESCE(NULLIF(c.package_name, ''), mp.package_name, '') AS display_package,
                p.paid_amount,
                ${withDiscount ? "p.paid_discount" : "0"} AS paid_discount,
                (p.customer_id IS NOT NULL) AS is_paid
            FROM customers c
            LEFT JOIN (
                SELECT customer_id,
                       SUM(amount) AS paid_amount
                       ${withDiscount ? ", SUM(COALESCE(discount, 0)) AS paid_discount" : ""}
                FROM payments
                WHERE company_id = ? AND MONTH(payment_date) = ? AND YEAR(payment_date) = ? AND deleted_at IS NULL
                GROUP BY customer_id
            ) p ON p.customer_id = c.id
            LEFT JOIN mikrotik_packages mp
                ON mp.id = c.package_id AND mp.company_id = c.company_id
            WHERE c.company_id = ? AND c.deleted_at IS NULL
            ORDER BY c.id ASC
        `;

        const params = [ctx.companyId, month, year, ctx.companyId];

        let rows;

        try {
            rows = await query(buildSql(true), params);
        } catch (e) {
            rows = await query(buildSql(false), params);
        }

        const now = new Date();
        const items = [];

        for (const r of rows) {
            const bill = toNumber(r.display_bill);
            const statusText = String(r.status || "").trim().toLowerCase();
            const isActive = statusText === "active";
            const isPaid = String(r.payment_status || "").trim().toLowerCase() === "paid" || Number(r.is_paid) === 1;
            const discount = toNumber(r.paid_discount);
            const promise = r.promise_date || null;
            const isExpired = computeExpired(r);
            const isFree = bill === 0;

            const match = {
                total: true,
                active: isActive,
                paid: isPaid,
                unpaid: !isPaid,
                expired: isExpired,
                inactive: statusText === "inactive",
                free: isFree,
                discount: discount > 0
            }[type];

            if (!match) continue;

            const expire = r.billing_cycle || null;
            const dayLeft = expire ? dayDiff(expire) : null;

            items.push({
                id: Number(r.id),
                customer_id: r.customer_id || "",
                name: pick(r, CANDIDATES.name) || "",
                sub: pick(r, CANDIDATES.sub) || "",
                username: pick(r, CANDIDATES.username) || "",
                conn_type: pick(r, CANDIDATES.type) || "PPPoE",
                mobile: pick(r, CANDIDATES.mobile) || "",
                address: pick(r, CANDIDATES.address) || "",
                package: r.display_package || "",
                bill,
                balance: toNumber(pick(r, CANDIDATES.balance)),
                discount,
                expire_date: asIso(expire),
                promise_date: asIso(promise),
                day_left: Number.isFinite(dayLeft) ? dayLeft : null,
                paid: isPaid,
                status: isExpired ? "expired" : (isActive ? "active" : (statusText || "inactive"))
            });
        }

        return res.json({
            success: true,
            type,
            title: LIST_TITLES[type],
            count: items.length,
            total_bill: items.reduce((s, i) => s + i.bill, 0),
            total_balance: items.reduce((s, i) => s + i.balance, 0),
            total_discount: items.reduce((s, i) => s + i.discount, 0),
            items
        });

    } catch (error) {
        console.error("[Dashboard] Customer list error:", error);

        return res.status(500).json({ success: false, message: "Failed to load customer list." });
    }
});

router.get("/chart", async (req, res) => {
    try {
        const ctx = await getContext(req);
        if (ctx.invalid) {
            return res.status(401).json({
                success: false,
                message: "Your session is no longer valid. Please log in again."
            });
        }

        if (!ctx.isSuperAdmin && !ctx.permissions.has("dashboard.chart")) {
            return res.status(403).json({
                success: false,
                message: "You do not have permission to view this chart."
            });
        }

        const year = clamp(toNumber(req.query.year) || new Date().getFullYear(), 2000, 2100);
        const month = clamp(toNumber(req.query.month) || (new Date().getMonth() + 1), 1, 12);
        const collectorId = Number(req.query.collector_id || 0);

        const base = `
            SELECT DAY(payment_date) AS d, COALESCE(SUM(amount), 0) AS amount, COUNT(*) AS bills
            FROM payments
            WHERE company_id = ?
              AND deleted_at IS NULL
              AND YEAR(payment_date) = ?
              AND MONTH(payment_date) = ?
        `;

        let rows;

        if (collectorId > 0) {
            /* needs payments.collected_by – if the column is named differently change it here */
            rows = await safeQuery(
                `${base} AND collected_by = ? GROUP BY DAY(payment_date)`,
                [ctx.companyId, year, month, collectorId],
                null
            );
        }

        if (!rows) {
            rows = await query(
                `${base} GROUP BY DAY(payment_date)`,
                [ctx.companyId, year, month]
            );
        }

        const days = new Date(year, month, 0).getDate();
        const amount = new Array(days).fill(0);
        const bills = new Array(days).fill(0);

        for (const r of rows) {
            const i = Number(r.d) - 1;

            if (i >= 0 && i < days) {
                amount[i] = toNumber(r.amount);
                bills[i] = toNumber(r.bills);
            }
        }

        return res.json({
            success: true,
            labels: Array.from({ length: days }, (_, i) => String(i + 1)),
            amount,
            bill: bills
        });

    } catch (error) {
        console.error("[Dashboard] Chart error:", error);

        return res.status(500).json({
            success: false,
            message: "Failed to load chart."
        });
    }
});

module.exports = router;
