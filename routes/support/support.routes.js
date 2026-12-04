"use strict";

const express = require("express");
const customerNotifications = require("../../services/notifications/customerNotification.service");

async function notifyCustomer(companyId, customerPk, type, title, body, dedupeKey) {
    if (!Number(companyId) || !Number(customerPk)) return;
    try {
        await customerNotifications.sendToCustomer({
            companyId: Number(companyId), customerPk: Number(customerPk),
            type, title, body, data: { route: "notifications" }, dedupeKey
        });
    } catch (error) {
        console.error("[customer-notifications] support:", error.message);
    }
}
const router = express.Router();
const db = require("../../config/database");
const { syncPppoeProfile } = require("../../services/mikrotik/pppoeProfileSync");
const { hasPermission, isAdmin, isSuperAdmin } = require("../../middleware/permission");

function requireAuth(req, res, next) {
    if (!req.session || !req.session.user_id) {
        return res.status(401).json({
            success: false,
            message: "আবার লগইন করুন।"
        });
    }
    next();
}

function getCompanyId(req) { return Number(req.session.company_id || 0); }

async function getTicketScope(req) {
 const role = String(req.session.role || '').trim().toLowerCase().replace(/[\s_-]+/g, '');
 if (['superadmin','admin','companyadmin','owner','manager'].includes(role)) return { sql: '', params: [] };
 if (['staff','employee','collector'].includes(role)) return { sql: ' AND t.staff_id = ?', params: [Number(req.session.user_id)] };
 if (role === 'reseller') {
  const [rows] = await db.query("SELECT r.id FROM resellers r INNER JOIN users u ON u.mobile = r.mobile AND u.company_id = r.company_id WHERE u.id = ? AND r.company_id = ? AND LOWER(u.role) = 'reseller' LIMIT 1", [Number(req.session.user_id), getCompanyId(req)]);
  if (!rows.length) return { sql: ' AND 1 = 0', params: [] };
  return { sql: ' AND t.customer_id IN (SELECT c.id FROM customers c WHERE c.reseller_id = ? AND c.company_id = ?)', params: [Number(rows[0].id), getCompanyId(req)] };
 }
 return { sql: ' AND 1 = 0', params: [] };
}

async function ticketPermission(req, res, key, legacyKey = null) {
 if (!getCompanyId(req)) { res.status(403).json({ success: false, message: 'কোম্পানি অ্যাক্সেস পাওয়া যায়নি।' }); return false; }
 if (isAdmin(req) || isSuperAdmin(req)) return true;
 let allowed = await hasPermission(req, key);
 if (!allowed && legacyKey) allowed = await hasPermission(req, legacyKey);
 if (!allowed) { res.status(403).json({ success: false, message: 'এই কাজের অনুমতি নেই।', permission: key }); return false; }
 return true;
}

router.use(requireAuth);

/*
|--------------------------------------------------------------------------
| TICKET CATEGORIES
|--------------------------------------------------------------------------
*/
router.get("/categories", async (req, res, next) => {
    try {
        if (!await ticketPermission(req, res, "support_category_view", "support_ticket_view")) return;
        const companyId = getCompanyId(req);
        const search = String(req.query.search || "").trim();

        let sql = `
            SELECT id, name, created_at
            FROM support_ticket_categories
            WHERE company_id = ?
        `;
        const params = [companyId];

        if (search) {
            sql += " AND name LIKE ?";
            params.push(`%${search}%`);
        }

        sql += " ORDER BY id DESC";

        const [rows] = await db.query(sql, params);
        return res.json({ success: true, data: rows });
    } catch (err) {
        next(err);
    }
});

router.post("/categories", async (req, res, next) => {
    try {
        if (!await ticketPermission(req, res, "support_category_manage", "support_ticket_manage")) return;
        const companyId = getCompanyId(req);
        const name = String(req.body.name || "").trim();

        if (!name) {
            return res.status(400).json({
                success: false,
                message: "Category Name আবশ্যক।"
            });
        }

        const [duplicates] = await db.query(
            `SELECT id FROM support_ticket_categories
             WHERE company_id = ? AND LOWER(TRIM(name)) = LOWER(TRIM(?))
             LIMIT 1`,
            [companyId, name]
        );
        if (duplicates.length) {
            return res.status(409).json({ success: false, message: "এই ISP অ্যাকাউন্টে এই টিকেট ক্যাটাগরি আগে থেকেই আছে।" });
        }

        const [result] = await db.query(
            "INSERT INTO support_ticket_categories (company_id, name) VALUES (?, ?)",
            [companyId, name]
        );

        return res.status(201).json({
            success: true,
            message: "ক্যাটাগরি তৈরি হয়েছে।",
            id: result.insertId
        });
    } catch (err) {
        next(err);
    }
});

router.delete("/categories/:id", async (req, res, next) => {
    try {
        if (!await ticketPermission(req, res, "support_category_manage", "support_ticket_manage")) return;
        const companyId = getCompanyId(req);
        const id = Number(req.params.id);

        await db.query(
            "DELETE FROM support_ticket_categories WHERE id = ? AND company_id = ?",
            [id, companyId]
        );

        return res.json({ success: true, message: "ক্যাটাগরি মুছে ফেলা হয়েছে।" });
    } catch (err) {
        next(err);
    }
});

/*
|--------------------------------------------------------------------------
| SUPPORT TICKETS
|--------------------------------------------------------------------------
*/

router.get("/staff", async (req, res, next) => {
    try {
        if (!await ticketPermission(req, res, "support_ticket_view")) return;
        const [rows] = await db.query(
            `SELECT id,
                    COALESCE(NULLIF(fullname,''), NULLIF(name,''), username) AS name
             FROM users
             WHERE company_id = ? AND status = 'active'
               AND role IN ('staff','collector')
             ORDER BY fullname, name`,
            [getCompanyId(req)]
        );
        return res.json({ success: true, data: rows });
    } catch (err) {
        next(err);
    }
});

router.get("/tickets", async (req, res, next) => {
    try {
        if (!await ticketPermission(req, res, 'support_ticket_view')) return;
        const companyId = getCompanyId(req);
        const scope = await getTicketScope(req);
        const { category_id, staff_name, ticket_type, status, search } = req.query;

        let sql = `
            SELECT t.id,
                   COALESCE(NULLIF(t.ticket_code,''), t.ticket_no) AS ticket_code,
                   t.ticket_no, t.customer_id, t.customer_name,
                   t.subject, t.message, t.staff_id, t.staff_name,
                   t.category_id, COALESCE(c.name, '') AS category_name,
                   t.ticket_type, t.status, t.created_at
            FROM support_tickets t
            LEFT JOIN support_ticket_categories c
              ON t.category_id = c.id AND c.company_id = t.company_id
            WHERE t.company_id = ? ${scope.sql}
        `;
        const params = [companyId, ...scope.params];

        if (category_id) {
            sql += " AND t.category_id = ?";
            params.push(Number(category_id));
        }
        if (staff_name) {
            sql += " AND t.staff_name = ?";
            params.push(String(staff_name).trim());
        }
        if (ticket_type) {
            sql += " AND t.ticket_type = ?";
            params.push(String(ticket_type).trim());
        }
        if (status) {
            const map = { Pending: "open", Process: "in_progress", Completed: "resolved" };
            sql += " AND t.status = ?";
            params.push(map[status] || status);
        }
        if (search) {
            sql += ` AND (
                t.ticket_code LIKE ? OR t.ticket_no LIKE ? OR
                t.customer_name LIKE ? OR t.subject LIKE ? OR
                t.message LIKE ? OR t.staff_name LIKE ?
            )`;
            const like = `%${String(search).trim()}%`;
            params.push(like, like, like, like, like, like);
        }

        sql += " ORDER BY t.id DESC";
        const [rows] = await db.query(sql, params);
        return res.json({ success: true, data: rows });
    } catch (err) {
        next(err);
    }
});

router.post("/tickets", async (req, res, next) => {
    try {
        if (!await ticketPermission(req, res, 'support_ticket_create', 'support_ticket_manage')) return;

        const companyId = getCompanyId(req);
        const customerName = String(req.body.customer_name || "").trim();
        const message = String(req.body.message || "").trim();

        if (!customerName || !message) {
            return res.status(400).json({
                success: false,
                message: "Customer Name এবং Message আবশ্যক।"
            });
        }

        const allowedTypes = ["High", "Medium", "Low"];
        const ticketType = allowedTypes.includes(String(req.body.ticket_type))
            ? String(req.body.ticket_type) : "Medium";

        const staffId = req.body.staff_id ? Number(req.body.staff_id) : null;
        const categoryId = req.body.category_id ? Number(req.body.category_id) : null;

        let staffName = null;
        if (staffId) {
            const [staff] = await db.query(
                `SELECT COALESCE(NULLIF(fullname,''), NULLIF(name,''), username) AS name
                 FROM users WHERE id = ? AND company_id = ?
                   AND status = 'active' AND role IN ('staff','collector') LIMIT 1`,
                [staffId, companyId]
            );
            if (!staff.length) {
                return res.status(400).json({ success: false, message: "সঠিক Staff নির্বাচন করুন।" });
            }
            staffName = staff[0].name;
        }

        if (categoryId) {
            const [category] = await db.query(
                "SELECT id FROM support_ticket_categories WHERE id = ? AND company_id = ? LIMIT 1",
                [categoryId, companyId]
            );
            if (!category.length) {
                return res.status(400).json({ success: false, message: "সঠিক Category নির্বাচন করুন।" });
            }
        }

        const ticketCode = "TCK-" + Date.now();
        const subject = String(req.body.subject || message).trim().slice(0, 255);

        const [result] = await db.query(
            `INSERT INTO support_tickets
             (ticket_no, ticket_code, company_id, user_id, customer_id,
              customer_name, subject, problem_type, priority, message,
              staff_id, staff_name, category_id, ticket_type, status)
             VALUES (?, ?, ?, ?, ?, ?, ?, 'Other', 'normal', ?, ?, ?, ?, ?, 'open')`,
            [
                ticketCode, ticketCode, companyId, Number(req.session.user_id),
                req.body.customer_id ? Number(req.body.customer_id) : null,
                customerName, subject, message,
                staffId, staffName, categoryId, ticketType
            ]
        );

        if (req.body.customer_id) {
            await notifyCustomer(companyId, Number(req.body.customer_id), "ticket",
                "সাপোর্ট টিকিট তৈরি হয়েছে", `আপনার টিকিট ${ticketCode} গ্রহণ করা হয়েছে।`, `ticket-created:${Date.now()}`);
        }

        return res.status(201).json({
            success: true,
            message: "নতুন সাপোর্ট টিকিট তৈরি হয়েছে।",
            id: result.insertId,
            ticket_code: ticketCode
        });
    } catch (err) {
        next(err);
    }
});

router.patch("/tickets/:id/assign", async (req, res, next) => {
    try {
        if (!await ticketPermission(req, res, "support_ticket_manage")) return;

        const companyId = getCompanyId(req);
        const id = Number(req.params.id);
        const staffId = req.body.staff_id ? Number(req.body.staff_id) : null;
        const categoryId = req.body.category_id ? Number(req.body.category_id) : null;
        const allowedTypes = ["High", "Medium", "Low"];
        const ticketType = allowedTypes.includes(String(req.body.ticket_type))
            ? String(req.body.ticket_type) : "Medium";

        let staffName = null;

        if (staffId) {
            const [staff] = await db.query(
                `SELECT COALESCE(NULLIF(fullname,''), NULLIF(name,''), username) AS name
                 FROM users WHERE id = ? AND company_id = ?
                   AND status = 'active' AND role IN ('staff','collector') LIMIT 1`,
                [staffId, companyId]
            );
            if (!staff.length) {
                return res.status(400).json({ success: false, message: "সঠিক Staff নির্বাচন করুন।" });
            }
            staffName = staff[0].name;
        }

        if (categoryId) {
            const [category] = await db.query(
                "SELECT id FROM support_ticket_categories WHERE id = ? AND company_id = ? LIMIT 1",
                [categoryId, companyId]
            );
            if (!category.length) {
                return res.status(400).json({ success: false, message: "সঠিক Category নির্বাচন করুন।" });
            }
        }

        const [result] = await db.query(
            `UPDATE support_tickets
             SET staff_id = ?, staff_name = ?, category_id = ?, ticket_type = ?
             WHERE id = ? AND company_id = ?`,
            [staffId, staffName, categoryId, ticketType, id, companyId]
        );

        if (!result.affectedRows) {
            return res.status(404).json({ success: false, message: "টিকিট পাওয়া যায়নি।" });
        }

        return res.json({ success: true, message: "টিকিট Assign ও Update হয়েছে।" });
    } catch (err) {
        next(err);
    }
});

router.patch("/tickets/:id/status", async (req, res, next) => {
    try {
        if (!await ticketPermission(req, res, 'support_ticket_status_update', 'support_ticket_manage')) return;

        const companyId = getCompanyId(req);
        const scope = await getTicketScope(req);
        const id = Number(req.params.id);
        const map = {
            Pending: "open",
            Process: "in_progress",
            Completed: "resolved",
            open: "open",
            in_progress: "in_progress",
            waiting_user: "waiting_user",
            resolved: "resolved",
            closed: "closed"
        };
        const status = map[String(req.body.status || "").trim()];

        if (!status) {
            return res.status(400).json({ success: false, message: "ভুল স্ট্যাটাস।" });
        }

        const [result] = await db.query(
            "UPDATE support_tickets t SET t.status = ? WHERE t.id = ? AND t.company_id = ?" + scope.sql,
            [status, id, companyId, ...scope.params]
        );

        if (!result.affectedRows) {
            return res.status(404).json({ success: false, message: "টিকিট পাওয়া যায়নি বা অনুমতি নেই।" });
        }

        const [[ticket]] = await db.query(
            "SELECT customer_id, ticket_code FROM support_tickets WHERE id = ? AND company_id = ? LIMIT 1",
            [id, companyId]
        );
        if (ticket?.customer_id) await notifyCustomer(companyId, Number(ticket.customer_id), "ticket",
            "সাপোর্ট টিকিট আপডেট", `আপনার টিকিট ${ticket.ticket_code || id}-এর নতুন অবস্থা: ${status}`,
            `ticket-status:${id}:${status}`);
        return res.json({ success: true, message: "টিকিট স্ট্যাটাস আপডেট হয়েছে।" });
    } catch (err) {
        next(err);
    }
});

router.delete("/tickets/:id", async (req, res, next) => {
    try {
        if (!await ticketPermission(req, res, 'support_ticket_delete', 'support_ticket_manage')) return;
        const companyId = getCompanyId(req);
        const scope = await getTicketScope(req);
        const id = Number(req.params.id);

        const [result] = await db.query(
            "DELETE t FROM support_tickets t WHERE t.id = ? AND t.company_id = ?" + scope.sql,
            [id, companyId, ...scope.params]
        );
        if (!result.affectedRows) return res.status(404).json({ success: false, message: "টিকিট পাওয়া যায়নি বা অনুমতি নেই।" });

        return res.json({ success: true, message: "টিকিট ডিলিট করা হয়েছে।" });
    } catch (err) {
        next(err);
    }
});

/*
|--------------------------------------------------------------------------
| SUPPORT NUMBERS
|--------------------------------------------------------------------------
*/
router.get("/numbers", async (req, res, next) => {
    try {
        if (!await ticketPermission(req, res, "support_number_view")) return;
        const companyId = getCompanyId(req);
        const search = String(req.query.search || "").trim();

        let sql = `
            SELECT id, name, mobile, start_time, end_time, created_at
            FROM support_numbers
            WHERE company_id = ?
        `;
        const params = [companyId];

        if (search) {
            sql += " AND (name LIKE ? OR mobile LIKE ?)";
            params.push(`%${search}%`, `%${search}%`);
        }

        sql += " ORDER BY id ASC";

        const [rows] = await db.query(sql, params);
        return res.json({ success: true, data: rows });
    } catch (err) {
        next(err);
    }
});

router.post("/numbers", async (req, res, next) => {
    try {
        if (!await ticketPermission(req, res, "support_number_manage")) return;
        const companyId = getCompanyId(req);
        const { name, mobile, start_time, end_time } = req.body;

        if (
            !String(name || "").trim() ||
            !String(mobile || "").trim() ||
            !String(start_time || "").trim() ||
            !String(end_time || "").trim()
        ) {
            return res.status(400).json({
                success: false,
                message: "Name, Mobile, Start Time এবং End Time আবশ্যক।"
            });
        }

        const [result] = await db.query(
            `INSERT INTO support_numbers (company_id, name, mobile, start_time, end_time)
             VALUES (?, ?, ?, ?, ?)`,
            [
                companyId,
                String(name).trim(),
                String(mobile).trim(),
                String(start_time).trim(),
                String(end_time).trim()
            ]
        );

        return res.status(201).json({
            success: true,
            message: "সাপোর্ট নম্বর যুক্ত হয়েছে।",
            id: result.insertId
        });
    } catch (err) {
        next(err);
    }
});

router.delete("/numbers/:id", async (req, res, next) => {
    try {
        if (!await ticketPermission(req, res, "support_number_manage")) return;
        const companyId = getCompanyId(req);
        const id = Number(req.params.id);

        await db.query(
            "DELETE FROM support_numbers WHERE id = ? AND company_id = ?",
            [id, companyId]
        );

        return res.json({ success: true, message: "সাপোর্ট নম্বর মুছে ফেলা হয়েছে।" });
    } catch (err) {
        next(err);
    }
});

/*
|--------------------------------------------------------------------------
| PACKAGE CHANGE REQUESTS
|--------------------------------------------------------------------------
*/
router.get("/package-changes", async (req, res, next) => {
    try {
        if (!await ticketPermission(req, res, "support_package_change_view")) return;
        const companyId = getCompanyId(req);
        const search = String(req.query.search || "").trim();

        let sql = `
            SELECT *
            FROM (
                SELECT
                    id,
                    company_id,
                    customer_id,
                    customer_name,
                    mobile,
                    previous_package,
                    requested_package,
                    status,
                    created_at,
                    'legacy' AS source
                FROM package_change_requests

                UNION ALL

                SELECT
                    t.id,
                    t.company_id,
                    c.customer_id,
                    c.name AS customer_name,
                    c.phone AS mobile,
                    COALESCE(NULLIF(c.package_name, ''), 'Unknown') AS previous_package,
                    COALESCE(NULLIF(p.alias_name, ''), p.package_name, 'Unknown') AS requested_package,
                    CASE
                        WHEN t.status = 'resolved' THEN 'accepted'
                        WHEN t.status = 'rejected' THEN 'rejected'
                        ELSE 'pending'
                    END AS status,
                    t.created_at,
                    'portal' AS source
                FROM customer_tickets t
                INNER JOIN customers c
                    ON c.id = t.customer_pk AND c.company_id = t.company_id
                LEFT JOIN mikrotik_packages p
                    ON p.id = t.requested_package_id AND p.company_id = t.company_id
                WHERE t.type = 'package_change'
            ) AS package_requests
            WHERE company_id = ?
        `;
        const params = [companyId];

        if (search) {
            sql += ` AND (
                CAST(customer_id AS CHAR) LIKE ? OR
                customer_name LIKE ? OR
                mobile LIKE ? OR
                previous_package LIKE ? OR
                requested_package LIKE ?
            )`;
            const like = `%${search}%`;
            params.push(like, like, like, like, like);
        }

        sql += " ORDER BY created_at DESC, id DESC";

        const [rows] = await db.query(sql, params);
        return res.json({ success: true, data: rows });
    } catch (err) {
        next(err);
    }
});

router.patch("/package-changes/:id/action", async (req, res, next) => {
    const conn = await db.getConnection();
    try {
        if (!await ticketPermission(req, res, "support_package_change_manage")) {
            conn.release();
            return;
        }

        const companyId = getCompanyId(req);
        const id = Number(req.params.id);
        const action = String(req.body.action || "").trim().toLowerCase();

        if (!["accepted", "rejected"].includes(action)) {
            conn.release();
            return res.status(400).json({ success: false, message: "ভুল অ্যাকশন।" });
        }

        if (String(req.body.source || "") === "portal") {
            await conn.beginTransaction();

            const [requests] = await conn.query(
                `SELECT *
                 FROM customer_tickets
                 WHERE id = ? AND company_id = ? AND type = 'package_change'
                 FOR UPDATE`,
                [id, companyId]
            );

            if (!requests.length) {
                await conn.rollback();
                conn.release();
                return res.status(404).json({ success: false, message: "রিকোয়েস্ট পাওয়া যায়নি।" });
            }

            const request = requests[0];
            if (!["open", "in_progress"].includes(String(request.status))) {
                await conn.rollback();
                conn.release();
                return res.status(409).json({
                    success: false,
                    message: "এই রিকোয়েস্টটি ইতিমধ্যে প্রসেস করা হয়েছে।"
                });
            }

            let mikrotikSync = { synced: false, reason: "NOT_APPLICABLE" };

            if (action === "accepted") {
                const [rows] = await conn.query(
                    `SELECT c.id, c.mikrotik_id, c.pppoe_username,
                            p.package_name, p.alias_name, p.profile_id, p.price,
                            s.ip, s.port, s.username, s.password
                     FROM customers c
                     INNER JOIN mikrotik_packages p
                        ON p.id = ? AND p.company_id = c.company_id
                       AND p.router_id = c.mikrotik_id
                     LEFT JOIN mikrotik_servers s
                        ON s.id = c.mikrotik_id AND s.company_id = c.company_id
                     WHERE c.id = ? AND c.company_id = ?
                     LIMIT 1
                     FOR UPDATE`,
                    [Number(request.requested_package_id), Number(request.customer_pk), companyId]
                );

                if (!rows.length) {
                    await conn.rollback();
                    conn.release();
                    return res.status(400).json({
                        success: false,
                        message: "গ্রাহক বা নির্বাচিত প্যাকেজটি আর পাওয়া যাচ্ছে না।"
                    });
                }

                const customer = rows[0];
                const packageName = String(customer.alias_name || customer.package_name || "").trim();
                const profileName = String(customer.profile_id || "").trim();
                const pppoeUsername = String(customer.pppoe_username || "").trim();
                const routerConfig = customer.ip ? {
                    host: customer.ip,
                    port: customer.port,
                    username: customer.username,
                    password: customer.password
                } : null;

                if (!packageName || !profileName || !pppoeUsername ||
                    !routerConfig || !routerConfig.username || !routerConfig.password) {
                    await conn.rollback();
                    conn.release();
                    return res.status(400).json({
                        success: false,
                        message: "প্যাকেজের MikroTik Profile, রাউটার লগইন বা PPPoE Secret তথ্য অসম্পূর্ণ।"
                    });
                }

                // MikroTik Secret-এর Profile সফলভাবে না বদলালে DB/রিকোয়েস্ট Accepted করা হবে না।
                mikrotikSync = await syncPppoeProfile(routerConfig, pppoeUsername, profileName);
                if (!mikrotikSync.synced) {
                    await conn.rollback();
                    conn.release();
                    return res.status(502).json({
                        success: false,
                        message: "MikroTik Secret-এর Profile পরিবর্তন হয়নি। তাই গ্রাহকের প্যাকেজও পরিবর্তন করা হয়নি।",
                        mikrotik: mikrotikSync
                    });
                }

                await conn.query(
                    `UPDATE customers
                     SET package_id = ?, package_name = ?, monthly_bill = ?
                     WHERE id = ? AND company_id = ?`,
                    [Number(request.requested_package_id), packageName, Number(customer.price || 0), Number(request.customer_pk), companyId]
                );
            }

            await conn.query(
                `UPDATE customer_tickets
                 SET status = ?, updated_at = CURRENT_TIMESTAMP
                 WHERE id = ? AND company_id = ?`,
                [action === "accepted" ? "resolved" : "rejected", id, companyId]
            );

            await conn.commit();
            conn.release();

            await notifyCustomer(companyId, Number(request.customer_pk), "package",
                action === "accepted" ? "প্যাকেজ পরিবর্তন সম্পন্ন" : "প্যাকেজ পরিবর্তনের অনুরোধ বাতিল",
                action === "accepted" ? "আপনার প্যাকেজ পরিবর্তন অনুমোদিত হয়েছে।" : "আপনার প্যাকেজ পরিবর্তনের অনুরোধটি বাতিল করা হয়েছে।",
                `package-portal:${id}:${action}`);

            return res.json({
                success: true,
                message: action === "accepted"
                    ? "প্যাকেজ পরিবর্তন সম্পন্ন হয়েছে। MikroTik Secret-এর Profile আপডেট হয়েছে।"
                    : "রিকোয়েস্ট বাতিল করা হয়েছে।",
                mikrotik: mikrotikSync
            });
        }

        await conn.beginTransaction();

        const [requests] = await conn.query(
            `SELECT * FROM package_change_requests
             WHERE id = ? AND company_id = ? FOR UPDATE`,
            [id, companyId]
        );

        if (!requests.length) {
            await conn.rollback();
            conn.release();
            return res.status(404).json({ success: false, message: "রিকোয়েস্ট পাওয়া যায়নি।" });
        }

        const reqRow = requests[0];

        if (reqRow.status !== "pending") {
            await conn.rollback();
            conn.release();
            return res.status(409).json({
                success: false,
                message: `এই রিকোয়েস্টটি ইতিমধ্যে ${reqRow.status} করা হয়েছে।`
            });
        }

        await conn.query(
            "UPDATE package_change_requests SET status = ? WHERE id = ? AND company_id = ?",
            [action, id, companyId]
        );

        let mikrotikSync = { synced: false, reason: "NOT_APPLICABLE" };

        if (action === "accepted") {
            await conn.query(
                `UPDATE customers
                 SET package_name = ?
                 WHERE id = ? AND company_id = ?`,
                [reqRow.requested_package, reqRow.customer_id, companyId]
            );

            const [custRows] = await conn.query(
                `SELECT c.pppoe_username, c.router_id, r.host, r.port, r.username, r.password
                 FROM customers c
                 LEFT JOIN mikrotik_routers r ON c.router_id = r.id
                 WHERE c.id = ? AND c.company_id = ?`,
                [reqRow.customer_id, companyId]
            );

            if (custRows.length && custRows[0].host && custRows[0].pppoe_username) {
                mikrotikSync = await syncPppoeProfile(
                    {
                        host: custRows[0].host,
                        port: custRows[0].port,
                        username: custRows[0].username,
                        password: custRows[0].password
                    },
                    custRows[0].pppoe_username,
                    reqRow.requested_package
                );
            }
        }

        await conn.commit();
        conn.release();

        await notifyCustomer(companyId, Number(reqRow.customer_id), "package",
            action === "accepted" ? "প্যাকেজ পরিবর্তন সম্পন্ন" : "প্যাকেজ পরিবর্তনের অনুরোধ বাতিল",
            action === "accepted" ? `আপনার প্যাকেজ ${reqRow.requested_package || ""} অনুমোদিত হয়েছে।` : "আপনার প্যাকেজ পরিবর্তনের অনুরোধটি বাতিল করা হয়েছে।",
            `package-request:${id}:${action}`);

        return res.json({
            success: true,
            message:
                action === "accepted"
                    ? mikrotikSync.synced
                        ? "প্যাকেজ অনুমোদিত হয়েছে এবং MikroTik প্রোফাইল আপডেট হয়েছে।"
                        : "প্যাকেজ অনুমোদিত হয়েছে (MikroTik সিঙ্ক পেন্ডিং বা রাউটার অফলাইন/ব্লকড)।"
                    : "রিকোয়েস্ট বাতিল করা হয়েছে।",
            mikrotik: mikrotikSync
        });
    } catch (err) {
        try {
            await conn.rollback();
            conn.release();
        } catch (_) {}
        next(err);
    }
});


module.exports = router;