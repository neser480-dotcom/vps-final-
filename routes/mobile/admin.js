"use strict";
/*
| routes/mobile/admin.js   (mount: /api/mobile/admin)
| Phase 1: Customer-এর Mobile অ্যাকাউন্ট তৈরি/রিসেট (ISP Admin/Staff Web UI ছাড়াই)।
| Dashboard/Area/Package ইত্যাদি Admin API Phase 2 (বিদ্যমান Service পুনঃব্যবহার করে)।
*/
const express = require("express");
const bcrypt = require("bcrypt");
const crypto = require("crypto");
const db = require("../../config/database");
const tokens = require("../../services/mobile/token.service");
const { requireBearer, requireMobilePermission, scopeCompanyId } = require("../../middleware/mobileAuth");
const { requireMobileSoftwareBilling, billingStatus } = require("../../middleware/mobileSoftwareBilling");
const { invokeRouter } = require("../../services/mobile/webBridge");
const { MEDIUMS, MEDIUM_DB_NAME, mapDashboard, emptySummary, daysIn, n } = require("../../services/mobile/adminMap");

/* বিদ্যমান Web Router (cached module; Web ফাইল অপরিবর্তিত) */
const dashboardRouter = require("../dashboard/dashboard.route");
const areaRouter = require("../area/area");

const router = express.Router();
router.use(requireBearer("admin"));

/* Software Billing: অবস্থা দেখা গেটের বাইরে (আটকে গেলেও অ্যাপ বিল দেখাতে পারে); বাকি সব Admin API গেটের ভেতরে (Web-এর মতো ৪০২) */
router.get("/billing-status", billingStatus);
router.use(requireMobileSoftwareBilling());

const ALPHABET = "abcdefghjkmnpqrstuvwxyzABCDEFGHJKMNPQRSTUVWXYZ23456789";
function randomPassword(len = 10) {
    let out = "";
    for (let i = 0; i < len; i++) out += ALPHABET[crypto.randomInt(ALPHABET.length)];
    return out;
}

/* POST /api/mobile/admin/customers/:id/mobile-account   body: { password? }  (customers.id) */
router.post("/customers/:id/mobile-account", requireMobilePermission("customer_edit"), async (req, res, next) => {
    try {
        const id = Number(req.params.id);
        if (!Number.isInteger(id) || id <= 0) {
            return res.status(400).json({ success: false, code: "BAD_REQUEST", message: "ভুল Customer ID।" });
        }
        const company = scopeCompanyId(req);               // super_admin ছাড়া সবসময় নিজের Company
        const [rows] = await db.execute(
            `SELECT id, company_id, customer_id FROM customers
             WHERE id = ? AND deleted_at IS NULL ${company ? "AND company_id = ?" : ""} LIMIT 1`,
            company ? [id, company] : [id]);
        if (!rows.length) {
            return res.status(404).json({ success: false, code: "NOT_FOUND", message: "Customer পাওয়া যায়নি।" });
        }
        const c = rows[0];
        const given = String(req.body?.password || "");
        if (given && (given.length < 8 || given.length > 100)) {
            return res.status(400).json({ success: false, code: "WEAK_PASSWORD", message: "Password ৮–১০০ অক্ষরের হতে হবে।" });
        }
        const plain = given || randomPassword();
        const hash = await bcrypt.hash(plain, 10);
        await db.execute(
            `INSERT INTO customer_mobile_accounts (company_id, customer_pk, password_hash, must_change_password, status)
             VALUES (?, ?, ?, 1, 'active')
             ON DUPLICATE KEY UPDATE password_hash = VALUES(password_hash),
                                     must_change_password = 1, status = 'active'`,
            [c.company_id, c.id, hash]);
        await tokens.revokeAllForSubject("customer", c.id);   // পুরনো সব Session বাতিল
        res.json({ success: true, customer_id: c.customer_id,
            temporary_password: given ? undefined : plain });  // শুধু একবার দেখানো হয়
    } catch (e) { next(e); }
});

/* =========================== Phase 2 =========================== */

const iso = (d) => (d instanceof Date ? d.toISOString().slice(0, 10) : d ? String(d).slice(0, 10) : "");

function ym(req) {
    const now = new Date();
    let year = Number(req.query.year) || now.getFullYear();
    let month = Number(req.query.month) || now.getMonth() + 1;
    if (!Number.isInteger(year) || year < 2000 || year > 2100) year = now.getFullYear();
    if (!Number.isInteger(month) || month < 1 || month > 12) month = now.getMonth() + 1;
    return { year, month };
}
function medium(req) {
    const m = String(req.query.medium || "all").toLowerCase();
    return m === "all" || MEDIUM_DB_NAME[m] ? m : null;
}
const bad = (res, message) => res.status(400).json({ success: false, code: "BAD_REQUEST", message });

/* Payment Medium: customer-recharge.service.js-এর PAYMENT_METHODS-এর সাথে মিল */
router.get("/mediums", (req, res) => res.json(MEDIUMS));

/* Dashboard: Web-এর /api/dashboard/data হুবহু পুনঃব্যবহার (Permission-ভিত্তিক কার্ড Web-এর মতোই) */
router.get("/dashboard", async (req, res, next) => {
    try {
        const { year, month } = ym(req);
        const med = medium(req);
        if (!med) return bad(res, "ভুল Payment Medium।");

        const r = await invokeRouter(dashboardRouter, req, {
            url: "/data", query: { month: `${year}-${String(month).padStart(2, "0")}` } });
        if (r.status !== 200 || !r.body || r.body.success === false) {
            return res.status(r.status || 502).json(r.body || { success: false, message: "Dashboard লোড হয়নি।" });
        }
        if (r.body.type === "super_admin") {
            return res.json({ ...emptySummary(), type: "super_admin", super_admin: r.body });
        }
        const summary = mapDashboard(r.body);
        if (med !== "all" && r.body.collection) {            // শুধু সংগ্রহ/শতাংশ Medium অনুযায়ী ফিল্টার
            const [rows] = await db.execute(
                `SELECT COALESCE(SUM(amount), 0) AS v FROM payments
                 WHERE company_id = ? AND MONTH(payment_date) = ? AND YEAR(payment_date) = ?
                   AND deleted_at IS NULL AND LOWER(payment_method) = LOWER(?)`,
                [req.auth.companyId, month, year, MEDIUM_DB_NAME[med]]);
            summary.collection = n(rows[0]?.v);
            summary.percent = summary.potential > 0
                ? Math.min(100, (summary.collection / summary.potential) * 100) : 0;
        }
        res.json(summary);
    } catch (e) { next(e); }
});

/* Chart: Web-এর /chart (Permission সহ) + Medium হলে একই মাসের Payment ফিল্টার */
router.get("/dashboard/chart", async (req, res, next) => {
    try {
        const { year, month } = ym(req);
        const med = medium(req);
        if (!med) return bad(res, "ভুল Payment Medium।");
        const mode = req.query.mode === "count" ? "count" : "amount";

        const r = await invokeRouter(dashboardRouter, req, {
            url: "/chart", query: { year: String(year), month: String(month) } });
        if (r.status !== 200 || !r.body || r.body.success === false) {
            return res.status(r.status || 502).json(r.body || { success: false, message: "Chart লোড হয়নি।" });
        }
        let values = mode === "count" ? r.body.bill : r.body.amount;
        if (med !== "all") {
            const [rows] = await db.execute(
                `SELECT DAY(payment_date) AS d, COALESCE(SUM(amount), 0) AS amount, COUNT(*) AS bills
                 FROM payments WHERE company_id = ? AND deleted_at IS NULL
                   AND YEAR(payment_date) = ? AND MONTH(payment_date) = ? AND LOWER(payment_method) = LOWER(?)
                 GROUP BY DAY(payment_date)`,
                [req.auth.companyId, year, month, MEDIUM_DB_NAME[med]]);
            values = new Array(daysIn(year, month)).fill(0);
            for (const row of rows) {
                const i = Number(row.d) - 1;
                if (i >= 0 && i < values.length) values[i] = n(mode === "count" ? row.bills : row.amount);
            }
        }
        res.json({ success: true, values });
    } catch (e) { next(e); }
});

/* Collector তালিকা (মাসের সংগ্রহ)। Reseller-এর টেবিল নেই, তাই খালি। */
router.get("/dashboard/people", requireMobilePermission("dashboard_collection_data"), async (req, res, next) => {
    try {
        const { year, month } = ym(req);
        if (req.query.type === "reseller" || req.auth.isSuperAdmin) return res.json({ balance: 0, items: [] });
        const [rows] = await db.execute(
            `SELECT u.id, u.fullname AS name, COALESCE(SUM(p.amount), 0) AS amount, COUNT(p.id) AS cnt
             FROM users u
             LEFT JOIN payments p ON p.created_by = u.id AND p.company_id = u.company_id
               AND p.deleted_at IS NULL AND MONTH(p.payment_date) = ? AND YEAR(p.payment_date) = ?
             WHERE u.company_id = ? AND u.role = 'collector'
             GROUP BY u.id, u.fullname ORDER BY amount DESC, u.fullname ASC`,
            [month, year, req.auth.companyId]);
        res.json({
            balance: rows.reduce((s, r) => s + n(r.amount), 0),
            items: rows.map((r) => ({ name: r.name || "", amount: n(r.amount), count: n(r.cnt) }))
        });
    } catch (e) { next(e); }
});

/* Area তালিকা: নিরাপদ read-only (Web-এর /areas/data MikroTik sync করে পুরনো Area মুছে ফেলে, তাই সেটি ডাকা হয় না) */
router.get("/areas", async (req, res, next) => {
    try {
        const company = scopeCompanyId(req);
        const [rows] = await db.execute(
            `SELECT a.id, a.name, a.remarks, a.mikrotik_id,
                    (SELECT COUNT(*) FROM sub_areas sa WHERE sa.area_id = a.id AND sa.company_id = a.company_id) AS subs
             FROM areas a ${company ? "WHERE a.company_id = ?" : ""} ORDER BY a.name ASC`,
            company ? [company] : []);
        res.json(rows.map((r) => ({
            id: r.id, name: r.name || "", description: r.remarks || "",
            subtitle: `${n(r.subs)} sub-area${r.mikrotik_id ? " · MikroTik" : ""}`
        })));
    } catch (e) { next(e); }
});

/* Area তৈরি/সম্পাদনা/মোছা: Web-এর /areas/action হুবহু (area_management Permission, MikroTik Area সুরক্ষা সহ) */
async function areaAction(req, res, next, action, id) {
    try {
        const r = await invokeRouter(areaRouter, req, { method: "POST", url: "/action", body: {
            action, id, name: String(req.body?.name || "").trim(),
            remarks: String(req.body?.description || "").trim() } });
        res.status(r.status || 500).json(r.body || { success: false, message: "ব্যর্থ হয়েছে।" });
    } catch (e) { next(e); }
}
const areaId = (req) => { const v = Number(req.params.id); return Number.isInteger(v) && v > 0 ? v : 0; };
router.post("/areas", (req, res, next) => areaAction(req, res, next, "add", 0));
router.put("/areas/:id", (req, res, next) =>
    areaId(req) ? areaAction(req, res, next, "update", areaId(req)) : bad(res, "ভুল Area ID।"));
router.delete("/areas/:id", (req, res, next) =>
    areaId(req) ? areaAction(req, res, next, "delete", areaId(req)) : bad(res, "ভুল Area ID।"));

/* Package: Area-র MikroTik router-এর Package (শুধু পড়া) */
router.get("/packages", async (req, res, next) => {
    try {
        const company = scopeCompanyId(req);
        const where = []; const params = [];
        if (company) { where.push("p.company_id = ?"); params.push(company); }
        if (req.query.area_id) {
            const aid = Number(req.query.area_id);
            if (!Number.isInteger(aid) || aid <= 0) return bad(res, "ভুল Area ID।");
            const [a] = await db.execute(
                `SELECT mikrotik_id FROM areas WHERE id = ? ${company ? "AND company_id = ?" : ""} LIMIT 1`,
                company ? [aid, company] : [aid]);
            if (!a.length || !a[0].mikrotik_id) return res.json({ count: 0, items: [] });
            where.push("p.router_id = ?"); params.push(a[0].mikrotik_id);
        }
        const [rows] = await db.execute(
            `SELECT p.id, COALESCE(NULLIF(p.alias_name, ''), p.package_name) AS name, p.price, p.created_at
             FROM mikrotik_packages p ${where.length ? "WHERE " + where.join(" AND ") : ""}
             ORDER BY p.price ASC, p.id ASC`, params);
        res.json({ count: rows.length, items: rows.map((r) => ({
            id: r.id, name: r.name, price: n(r.price), created_at: iso(r.created_at) })) });
    } catch (e) { next(e); }
});

/* Customer Ticket ও Package-পরিবর্তনের অনুরোধ (দেখা: customer_list, হালনাগাদ: customer_edit) */
router.get("/tickets", requireMobilePermission("customer_list"), async (req, res, next) => {
    try {
        const company = scopeCompanyId(req);
        const st = ["open", "in_progress", "resolved", "rejected"].includes(req.query.status) ? req.query.status : null;
        const where = []; const params = [];
        if (company) { where.push("t.company_id = ?"); params.push(company); }
        if (st) { where.push("t.status = ?"); params.push(st); }
        const [rows] = await db.execute(
            `SELECT t.id, t.type, t.subject, t.message, t.status, t.admin_note, t.requested_package_id, t.created_at,
                    c.customer_id AS customer_code, c.name AS customer_name, c.phone
             FROM customer_tickets t JOIN customers c ON c.id = t.customer_pk AND c.company_id = t.company_id
             ${where.length ? "WHERE " + where.join(" AND ") : ""} ORDER BY t.id DESC LIMIT 100`, params);
        res.json({ count: rows.length, items: rows.map((r) => ({ ...r, created_at: iso(r.created_at) })) });
    } catch (e) { next(e); }
});

router.put("/tickets/:id", requireMobilePermission("customer_edit"), async (req, res, next) => {
    try {
        const id = Number(req.params.id);
        const status = String(req.body?.status || "");
        if (!Number.isInteger(id) || id <= 0 || !["open", "in_progress", "resolved", "rejected"].includes(status)) {
            return bad(res, "ভুল অনুরোধ।");
        }
        const company = scopeCompanyId(req);
        const note = String(req.body?.admin_note || "").trim().slice(0, 500) || null;
        const [r] = await db.execute(
            `UPDATE customer_tickets SET status = ?, admin_note = ? WHERE id = ? ${company ? "AND company_id = ?" : ""}`,
            company ? [status, note, id, company] : [status, note, id]);
        if (!r.affectedRows) return res.status(404).json({ success: false, code: "NOT_FOUND", message: "পাওয়া যায়নি।" });
        res.json({ success: true });
    } catch (e) { next(e); }
});


function requireSupportPermission(primary, legacy) {
    return async (req, res, next) => {
        try {
            if (!req.auth || req.auth.type !== "admin") {
                return res.status(401).json({ success: false, message: "আবার লগইন করুন।" });
            }
            if (req.auth.hasFullAccess) return next();
            const keys = legacy ? [primary, legacy] : [primary];
            const placeholders = keys.map(() => "?").join(",");
            const [rows] = await db.execute(
                `SELECT permission_key, allowed FROM user_permissions
                 WHERE user_id = ? AND company_id = ? AND permission_key IN (${placeholders})`,
                [req.auth.userId, req.auth.companyId, ...keys]);
            if (rows.some(row => Number(row.allowed) === 1)) return next();
            return res.status(403).json({
                success: false, code: "FORBIDDEN",
                message: `আপনার এই কাজের অনুমতি নেই। (প্রয়োজন: ${primary})`
            });
        } catch (e) { return next(e); }
    };
}

/* ISP Support Tickets: Web support module-এর mobile endpoints. */
function supportScope(req) {
    const role = String(req.auth.role || "").trim().toLowerCase().replace(/[\s_-]+/g, "");
    if (["superadmin", "admin", "companyadmin", "owner", "manager"].includes(role)) return { sql: "", params: [] };
    if (["staff", "employee", "collector"].includes(role)) return { sql: " AND t.staff_id = ?", params: [Number(req.auth.userId)] };
    return { sql: " AND 1 = 0", params: [] };
}
router.get("/support/staff", requireSupportPermission("support_ticket_view"), async (req, res, next) => {
    try {
        const company = scopeCompanyId(req);
        if (!company) return res.status(403).json({ success: false, message: "কোম্পানি অ্যাক্সেস পাওয়া যায়নি।" });
        const [rows] = await db.execute(
            "SELECT id, COALESCE(NULLIF(fullname,''), NULLIF(name,''), username) AS name FROM users WHERE company_id = ? AND status = 'active' AND role IN ('staff','collector') ORDER BY fullname, name",
            [company]);
        res.json({ success: true, data: rows });
    } catch (e) { next(e); }
});
router.get("/support/categories", requireSupportPermission("support_category_view", "support_ticket_view"), async (req, res, next) => {
    try {
        const company = scopeCompanyId(req);
        if (!company) return res.status(403).json({ success: false, message: "কোম্পানি অ্যাক্সেস পাওয়া যায়নি।" });
        const search = String(req.query.search || "").trim().slice(0, 100);
        const [rows] = await db.execute(
            "SELECT id, name, created_at FROM support_ticket_categories WHERE company_id = ? AND (? = '' OR name LIKE ?) ORDER BY id DESC",
            [company, search, "%" + search + "%"]);
        res.json({ success: true, data: rows });
    } catch (e) { next(e); }
});
router.post("/support/categories", requireSupportPermission("support_category_manage", "support_ticket_manage"), async (req, res, next) => {
    try {
        const company = scopeCompanyId(req);
        const name = String(req.body?.name || "").trim().slice(0, 100);
        if (!company) return res.status(403).json({ success: false, message: "কোম্পানি অ্যাক্সেস পাওয়া যায়নি।" });
        if (!name) return bad(res, "Category Name আবশ্যক।");
        const [dupes] = await db.execute("SELECT id FROM support_ticket_categories WHERE company_id = ? AND LOWER(TRIM(name)) = LOWER(TRIM(?)) LIMIT 1", [company, name]);
        if (dupes.length) return res.status(409).json({ success: false, message: "এই ক্যাটাগরি আগে থেকেই আছে।" });
        const [r] = await db.execute("INSERT INTO support_ticket_categories (company_id, name) VALUES (?, ?)", [company, name]);
        res.status(201).json({ success: true, id: r.insertId });
    } catch (e) { next(e); }
});
router.delete("/support/categories/:id", requireSupportPermission("support_category_manage", "support_ticket_manage"), async (req, res, next) => {
    try {
        const company = scopeCompanyId(req), id = Number(req.params.id);
        if (!company) return res.status(403).json({ success: false, message: "কোম্পানি অ্যাক্সেস পাওয়া যায়নি।" });
        const [r] = await db.execute("DELETE FROM support_ticket_categories WHERE id = ? AND company_id = ?", [id, company]);
        if (!r.affectedRows) return res.status(404).json({ success: false, message: "ক্যাটাগরি পাওয়া যায়নি।" });
        res.json({ success: true });
    } catch (e) { next(e); }
});
router.post("/support-tickets", requireSupportPermission("support_ticket_create", "support_ticket_manage"), async (req, res, next) => {
    try {
        const company = scopeCompanyId(req);
        const customerName = String(req.body?.customer_name || "").trim().slice(0, 150);
        const message = String(req.body?.message || "").trim();
        if (!company) return res.status(403).json({ success: false, message: "কোম্পানি অ্যাক্সেস পাওয়া যায়নি।" });
        if (!customerName || !message) return bad(res, "Customer Name এবং Message আবশ্যক।");
        const type = ["High", "Medium", "Low"].includes(String(req.body?.ticket_type)) ? String(req.body.ticket_type) : "Medium";
        const staffId = req.body?.staff_id ? Number(req.body.staff_id) : null;
        const categoryId = req.body?.category_id ? Number(req.body.category_id) : null;
        let staffName = null;
        if (staffId) {
            const [rows] = await db.execute("SELECT COALESCE(NULLIF(fullname,''), NULLIF(name,''), username) AS name FROM users WHERE id = ? AND company_id = ? AND status = 'active' AND role IN ('staff','collector') LIMIT 1", [staffId, company]);
            if (!rows.length) return bad(res, "সঠিক Staff নির্বাচন করুন।");
            staffName = rows[0].name;
        }
        if (categoryId) {
            const [rows] = await db.execute("SELECT id FROM support_ticket_categories WHERE id = ? AND company_id = ? LIMIT 1", [categoryId, company]);
            if (!rows.length) return bad(res, "সঠিক Category নির্বাচন করুন।");
        }
        const code = "TCK-" + Date.now();
        const subject = String(req.body?.subject || message).trim().slice(0, 255);
        const customerId = req.body?.customer_id ? Number(req.body.customer_id) : null;
        const [r] = await db.execute(
            "INSERT INTO support_tickets (ticket_no,ticket_code,company_id,user_id,customer_id,customer_name,subject,problem_type,priority,message,staff_id,staff_name,category_id,ticket_type,status) VALUES (?,?,?,?,?,?,?,'Other','normal',?,?,?,?,?,'open')",
            [code, code, company, req.auth.userId, customerId, customerName, subject, message, staffId, staffName, categoryId, type]);
        res.status(201).json({ success: true, id: r.insertId, ticket_code: code });
    } catch (e) { next(e); }
});
router.patch("/support-tickets/:id/assign", requireMobilePermission("support_ticket_manage"), async (req, res, next) => {
    try {
        const company = scopeCompanyId(req), id = Number(req.params.id);
        if (!company) return res.status(403).json({ success: false, message: "কোম্পানি অ্যাক্সেস পাওয়া যায়নি।" });
        const staffId = req.body?.staff_id ? Number(req.body.staff_id) : null;
        const categoryId = req.body?.category_id ? Number(req.body.category_id) : null;
        const type = ["High", "Medium", "Low"].includes(String(req.body?.ticket_type)) ? String(req.body.ticket_type) : "Medium";
        let staffName = null;
        if (staffId) {
            const [rows] = await db.execute("SELECT COALESCE(NULLIF(fullname,''), NULLIF(name,''), username) AS name FROM users WHERE id = ? AND company_id = ? AND status = 'active' AND role IN ('staff','collector') LIMIT 1", [staffId, company]);
            if (!rows.length) return bad(res, "সঠিক Staff নির্বাচন করুন।");
            staffName = rows[0].name;
        }
        if (categoryId) {
            const [rows] = await db.execute("SELECT id FROM support_ticket_categories WHERE id = ? AND company_id = ? LIMIT 1", [categoryId, company]);
            if (!rows.length) return bad(res, "সঠিক Category নির্বাচন করুন।");
        }
        const [r] = await db.execute("UPDATE support_tickets SET staff_id = ?, staff_name = ?, category_id = ?, ticket_type = ? WHERE id = ? AND company_id = ?", [staffId, staffName, categoryId, type, id, company]);
        if (!r.affectedRows) return res.status(404).json({ success: false, message: "টিকিট পাওয়া যায়নি।" });
        res.json({ success: true });
    } catch (e) { next(e); }
});
router.delete("/support-tickets/:id", requireSupportPermission("support_ticket_delete", "support_ticket_manage"), async (req, res, next) => {
    try {
        const company = scopeCompanyId(req), id = Number(req.params.id);
        if (!company) return res.status(403).json({ success: false, message: "কোম্পানি অ্যাক্সেস পাওয়া যায়নি।" });
        const scope = supportScope(req);
        const [r] = await db.execute("DELETE t FROM support_tickets t WHERE t.id = ? AND t.company_id = ?" + scope.sql, [id, company, ...scope.params]);
        if (!r.affectedRows) return res.status(404).json({ success: false, message: "টিকিট পাওয়া যায়নি বা অনুমতি নেই।" });
        res.json({ success: true });
    } catch (e) { next(e); }
});

/* ISP Support Tickets: mobile equivalent of Web support/tickets. */
router.get("/support-tickets", requireMobilePermission("support_ticket_view"), async (req, res, next) => {
    try {
        const company = scopeCompanyId(req);
        if (!company) return res.status(403).json({ success: false, message: "কোম্পানি অ্যাক্সেস পাওয়া যায়নি।" });
        const status = String(req.query.status || "").trim();
        const search = String(req.query.search || "").trim().slice(0, 100);
        const scope = supportScope(req);
        const where = ["t.company_id = ?" + scope.sql];
        const params = [company, ...scope.params];
        const statusMap = { Pending: "open", Process: "in_progress", Completed: "resolved" };
        if (status) {
            const normalized = statusMap[status] || status;
            if (!["open", "in_progress", "waiting_user", "resolved", "closed"].includes(normalized)) {
                return bad(res, "ভুল স্ট্যাটাস।");
            }
            where.push("t.status = ?");
            params.push(normalized);
        }
        if (search) {
            where.push("(t.ticket_code LIKE ? OR t.ticket_no LIKE ? OR t.customer_name LIKE ? OR t.subject LIKE ? OR t.message LIKE ? OR t.staff_name LIKE ?)");
            const like = "%" + search + "%";
            params.push(like, like, like, like, like, like);
        }
        const [rows] = await db.execute(
            `SELECT t.id, COALESCE(NULLIF(t.ticket_code,''), t.ticket_no) AS ticket_code,
                    t.customer_id, t.customer_name, t.subject, t.message, t.staff_id, t.staff_name, t.category_id,
                    t.ticket_type, t.status, t.created_at, COALESCE(c.name, '') AS category_name
             FROM support_tickets t
             LEFT JOIN support_ticket_categories c ON c.id = t.category_id AND c.company_id = t.company_id
             WHERE ${where.join(" AND ")} ORDER BY t.id DESC LIMIT 200`, params);
        return res.json({ success: true, count: rows.length, items: rows.map(r => ({ ...r, created_at: iso(r.created_at) })) });
    } catch (e) { next(e); }
});

router.patch("/support-tickets/:id/status", requireSupportPermission("support_ticket_status_update", "support_ticket_manage"), async (req, res, next) => {
    try {
        const company = scopeCompanyId(req);
        if (!company) return res.status(403).json({ success: false, message: "কোম্পানি অ্যাক্সেস পাওয়া যায়নি।" });
        const id = Number(req.params.id);
        const map = { Pending: "open", Process: "in_progress", Completed: "resolved",
            open: "open", in_progress: "in_progress", waiting_user: "waiting_user", resolved: "resolved", closed: "closed" };
        const status = map[String(req.body?.status || "").trim()];
        if (!Number.isInteger(id) || id <= 0 || !status) return bad(res, "ভুল টিকিট বা স্ট্যাটাস।");
        const [result] = await db.execute(
            "UPDATE support_tickets SET status = ? WHERE id = ? AND company_id = ?" + supportScope(req).sql,
            [status, id, company, ...supportScope(req).params]);
        if (!result.affectedRows) return res.status(404).json({ success: false, message: "টিকিট পাওয়া যায়নি।" });
        return res.json({ success: true, message: "টিকিটের স্ট্যাটাস আপডেট হয়েছে।" });
    } catch (e) { next(e); }
});


/* Reseller portal — call the existing Web router to preserve company-scoped rules. */
const resellerPortalRouter = require("../reseller/reseller-portal.routes");
function resellerBridge(method, url, queryFromReq = true) {
    return async (req, res, next) => {
        try {
            const result = await invokeRouter(resellerPortalRouter, req, {
                method, url, query: queryFromReq ? { ...req.query } : {}, body: req.body || {}
            });
            return res.status(result.status || 500).json(result.body || { success: false, message: "Reseller request failed." });
        } catch (e) { return next(e); }
    };
}
router.get("/resellers", resellerBridge("GET", "/resellers"));
router.post("/resellers", resellerBridge("POST", "/resellers", false));
router.delete("/resellers/:id", (req, res, next) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) return bad(res, "ভুল Reseller ID।");
    return resellerBridge("DELETE", `/resellers/${id}`, false)(req, res, next);
});
router.get("/reseller-options", resellerBridge("GET", "/options"));
router.get("/reseller-recharges", resellerBridge("GET", "/recharges"));
router.patch("/reseller-recharges/:id/status", (req, res, next) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) return bad(res, "ভুল Recharge ID।");
    return resellerBridge("PATCH", `/recharges/${id}/status`, false)(req, res, next);
});
router.get("/reseller-sms-requests", resellerBridge("GET", "/sms-requests"));
router.patch("/reseller-sms-requests/:id/status", (req, res, next) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) return bad(res, "ভুল SMS Request ID।");
    return resellerBridge("PATCH", `/sms-requests/${id}/status`, false)(req, res, next);
});
router.get("/reseller-withdrawals", resellerBridge("GET", "/withdrawals"));
router.patch("/reseller-withdrawals/:id/status", (req, res, next) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) return bad(res, "ভুল Withdrawal ID।");
    return resellerBridge("PATCH", `/withdrawals/${id}/status`, false)(req, res, next);
});


/* ISP software bill and payment history — reuse the existing Web controller. */
const softwareBillingRouter = require("../software-billing/softwareBilling");
router.get("/software-billing/current", async (req, res, next) => {
    try {
        const result = await invokeRouter(softwareBillingRouter, req, { method: "GET", url: "/current" });
        return res.status(result.status || 500).json(result.body || { success: false });
    } catch (e) { next(e); }
});
router.get("/software-billing/history", async (req, res, next) => {
    try {
        const result = await invokeRouter(softwareBillingRouter, req, { method: "GET", url: "/history" });
        return res.status(result.status || 500).json(result.body || { success: false });
    } catch (e) { next(e); }
});

router.get("/software-billing/upgrade-options", async (req, res, next) => {
    try {
        const result = await invokeRouter(softwareBillingRouter, req, { method: "GET", url: "/upgrade-options" });
        return res.status(result.status || 500).json(result.body || { success: false });
    } catch (e) { next(e); }
});
router.post("/software-billing/upgrade-request", async (req, res, next) => {
    try {
        const result = await invokeRouter(softwareBillingRouter, req, {
            method: "POST", url: "/upgrade-request", body: req.body || {}, csrf: true
        });
        return res.status(result.status || 500).json(result.body || { success: false });
    } catch (e) { next(e); }
});

/* Phase 3 */
router.use("/mikrotik", require("./adminMikrotik"));
router.use("/customers", require("./adminCustomers"));
router.use("/super", require("./adminSuper"));


/* SMS Board — existing Web router preserves sms_board permission and company scope. */
const messageRouter = require("../message/message");
async function messageBridge(req,res,next,method,url,query={},body={}) {
    try {
        const out = await invokeRouter(messageRouter,req,{method,url,query,body});
        return res.status(out.status || 500).json(out.body || {success:false});
    } catch (e) { return next(e); }
}
router.get("/message/balance",(req,res,next)=>messageBridge(req,res,next,"GET","/balance"));
router.get("/message/areas",(req,res,next)=>messageBridge(req,res,next,"GET","/areas"));
router.get("/message/log",(req,res,next)=>messageBridge(req,res,next,"GET","/log",req.query));
router.get("/message/templates",(req,res,next)=>messageBridge(req,res,next,"GET","/templates"));
router.put("/message/templates/:event",(req,res,next)=>messageBridge(req,res,next,"PUT",`/templates/${req.params.event}`,{},req.body));
router.post("/message/bulk/preview",(req,res,next)=>messageBridge(req,res,next,"POST","/bulk/preview",{},req.body));
router.post("/message/bulk/send",(req,res,next)=>messageBridge(req,res,next,"POST","/bulk/send",{},req.body));
router.get("/message/purchase/price",(req,res,next)=>messageBridge(req,res,next,"GET","/purchase/price",req.query));
router.post("/message/purchase",(req,res,next)=>messageBridge(req,res,next,"POST","/purchase",{},req.body));

module.exports = router;


/* Customer push notifications: reuse Web settings/history/broadcast logic. */
const customerNotificationsRouter = require("../notifications/customer-notifications.routes");
async function customerNotificationsBridge(req,res,next,method,url,query={},body={}) {
  try { const out=await invokeRouter(customerNotificationsRouter,req,{method,url,query,body});
    return res.status(out.status||500).json(out.body||{success:false});
  } catch(e){return next(e);}
}
router.get("/customer-notifications/settings",(req,res,next)=>customerNotificationsBridge(req,res,next,"GET","/settings"));
router.put("/customer-notifications/settings",(req,res,next)=>customerNotificationsBridge(req,res,next,"PUT","/settings",{},req.body));
router.get("/customer-notifications/history",(req,res,next)=>customerNotificationsBridge(req,res,next,"GET","/history",req.query));
router.post("/customer-notifications/broadcast",(req,res,next)=>customerNotificationsBridge(req,res,next,"POST","/broadcast",{},req.body));
