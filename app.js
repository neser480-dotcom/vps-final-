"use strict";

const express = require("express");
const session = require("express-session");
const MySQLStore =
    require("express-mysql-session")(session);
const cookieParser = require("cookie-parser");
const path = require("path");

const security = require("./middleware/security");
const { isSuperAdmin, requirePermission } = require("./middleware/permission");
const { requireAuth } = require("./middleware/auth");

require("dotenv").config();


/*
|--------------------------------------------------------------------------
| ADMIN ROUTES
|--------------------------------------------------------------------------
*/

const adminUsersRoutes =
    require("./routes/admin/users");

const adminProfileRoutes =
    require("./routes/admin/profile");

const adminPermissionsRoutes =
    require("./routes/admin/permissions");
const adminPricingRoutes =
    require("./routes/admin/pricing");
const billingManualRoutes =
    require("./routes/billing/billingManual");

const billingRoutes =
    require("./routes/billing/billing");
const websiteManagementRoutes = require("./routes/admin/website-management");
const appDownloadRoutes =
    require("./routes/app-download/appDownload");
const websiteSupportRoutes = require("./routes/public/website-support.routes");
const supportNumbersRoutes = require("./routes/super-admin/support-numbers.routes");
const bandwidthRoutes = require("./routes/bandwidth/bandwidth.routes");
const resellerPortalRoutes = require("./routes/reseller/reseller-portal.routes");
const aiHelpRoutes = require("./routes/ai-help/ai-help.routes");
const customerNotificationRoutes = require("./routes/notifications/customer-notifications.routes");
const customerNotificationPublicRoutes = require("./routes/notifications/public.routes");
const customerDueReminderJob = require("./services/notifications/customerDueReminderJob");
/*
|--------------------------------------------------------------------------
| staff routes|--------------------------------------------------------------------------
*/
   const customerAutoExpireJob = require("./services/customers/customerAutoExpireJob");
const staffRoutes = require("./routes/staff/staff.routes");
const salaryRoutes = require("./routes/staff/salary.routes");
const collectorRoutes = require("./routes/staff/collector/collector.routes");
const managerRoutes = require("./routes/staff/manager/manager.routes");
/*
|--------------------------------------------------------------------------
| AUTH / REGISTER
|--------------------------------------------------------------------------
*/

const authRoutes =
    require("./routes/auth/auth");

const mobileRoutes = require("./routes/mobile");
const registerRoutes =
    require("./routes/auth/register");
const noticeRoutes = require("./routes/notices/notices");
const messageRoutes = require("./routes/message/message");

/*
|--------------------------------------------------------------------------
| COMMON ROUTES
|--------------------------------------------------------------------------
*/

const sidebarRoutes =
    require("./routes/common/sidebar");

const areaRoutes =
    require("./routes/area/area");

const routerRoutes =
    require("./routes/mikrotik/router");
const customerRouterManagementRoutes =
    require("./routes/router-management/customerRouter.routes");

const dashboardRoutes =
    require("./routes/dashboard/dashboard.route");

const reportsRoutes =
    require("./routes/reports/reports");

const activityLogRoutes =
    require("./routes/activity/activity-log.server");

const expenditureRoutes = require("./routes/billing/expenditure.routes");

const oltRoutes = require("./routes/olt/olt");
const oltMonitorRoutes = require("./routes/olt/olt-monitor");
/*
|--------------------------------------------------------------------------
| CUSTOMER ROUTES
|--------------------------------------------------------------------------
*/

const customerRoutes =
    require("./routes/customers/customers");

const customerAddRoutes =
    require("./routes/customers/customers-add");

const customerRechargeRoutes =
    require("./routes/customers/customers-recharge");

const customerManageRoutes =
    require("./routes/customers/customers-manage");

const customerBulkRoutes =
    require("./routes/customers/customers-bulk");

/*
|--------------------------------------------------------------------------
| BULK RECHARGE
|--------------------------------------------------------------------------
*/

const customerBulkRechargeRoutes =
    require("./routes/customers/customers-bulk-recharge");

const customerCsvRoutes =
    require("./routes/customers/customers-csv");

const customerExtrasRoutes =
    require("./routes/customers/customers-extras");

const { multipart } =
    require("./middleware/multipart");

const activeCustomerRoutes =
    require("./routes/customers/activeCustomerRoutes");


/*
|--------------------------------------------------------------------------
| MONITORING ROUTES
|--------------------------------------------------------------------------
*/

const monitoringRoutes =
    require("./routes/monitoring/monitoring");

const interfaceMonitorRoutes =
    require("./routes/monitoring/interfaceMonitor");

const customerTrafficRoutes =
    require("./routes/monitoring/customerTraffic");


/*
|--------------------------------------------------------------------------
| SOFTWARE BILLING
|--------------------------------------------------------------------------
*/

const softwareBillingRoutes =
    require("./routes/software-billing/softwareBilling");
const billingExtendRoutes = require("./routes/software-billing/billingExtend");
const monthlyBilling = require("./services/monthlyBilling");

const {
    requireSoftwareBilling
} = require("./middleware/softwareBilling");

const paymentGatewayRoutes =
    require("./routes/billing/paymentGateway");

const smsResponderRoutes =
    require("./routes/billing/smsResponder");


/*
|--------------------------------------------------------------------------
| EXPRESS APP
|--------------------------------------------------------------------------
*/

const app =
    express();

app.disable("x-powered-by");
app.use(security.headers());
if (process.env.TRUST_PROXY) app.set("trust proxy", Number(process.env.TRUST_PROXY));

/*
|--------------------------------------------------------------------------
| BODY PARSER
|--------------------------------------------------------------------------
*/

app.use(
    express.json({ limit: "600kb" })
);

app.use(
    express.urlencoded({
        extended: true
    })
);


/*
|--------------------------------------------------------------------------
| MULTIPART
|--------------------------------------------------------------------------
*/

app.use(
    multipart()
);


/*
|--------------------------------------------------------------------------
| COOKIE PARSER
|--------------------------------------------------------------------------
*/

app.use(
    cookieParser()
);


/*
|--------------------------------------------------------------------------
| MYSQL SESSION STORE
|--------------------------------------------------------------------------
*/

const sessionStore =
    new MySQLStore({

        host:
            process.env.DB_HOST ||
            "127.0.0.1",

        port:
            Number(
                process.env.DB_PORT ||
                3306
            ),

        user:
            process.env.DB_USER ||
            "root",

        password:
            process.env.DB_PASSWORD ||
            "",

        database:
            process.env.DB_NAME ||
            "ispbilling",

        createDatabaseTable:
            true,

        clearExpired:
            true,

        checkExpirationInterval:
            15 * 60 * 1000,

        expiration:
            24 * 60 * 60 * 1000

    });


/*
|--------------------------------------------------------------------------
| SESSION
|--------------------------------------------------------------------------
*/

app.use(
    session({

        name:
            "ispbilling.sid",

        secret:
            process.env.SESSION_SECRET ||
            (() => {
                if (process.env.NODE_ENV === "production") {
                    throw new Error("SESSION_SECRET is required in production");
                }
                return "ispbilling_node_test_secret";
            })(),

        store:
            sessionStore,

        resave:
            false,

        saveUninitialized:
            false,

        rolling:
            true,

        cookie: {

            httpOnly:
                true,

            maxAge:
                24 * 60 * 60 * 1000,

            sameSite:
                "lax",

            secure:
                process.env.COOKIE_SECURE === "true",

            path:
                "/"

        }

    })
);

/*
|--------------------------------------------------------------------------
| AUTHENTICATED PAGE CACHE + SUPER ADMIN ROUTE GUARD
|--------------------------------------------------------------------------
| Prevent private pages from being restored from browser/proxy cache.
| Super Admin URLs are checked against the current database role on every request.
*/
const accessDb = require("./config/database");

function normalizeAccessRole(role) {
    return String(role || "").trim().toLowerCase().replace(/[\s_-]+/g, "");
}

async function requireSuperAdminArea(req, res, next) {
    const isApi = String(req.originalUrl || "").startsWith("/api/");

    if (!req.session || !req.session.user_id) {
        return isApi
            ? res.status(401).json({ success: false, message: "Authentication required." })
            : res.redirect("/");
    }

    try {
        const [rows] = await accessDb.execute(
            "SELECT role, status, company_id FROM users WHERE id = ? LIMIT 1",
            [req.session.user_id]
        );

        if (!rows.length || String(rows[0].status || "").toLowerCase() !== "active") {
            await new Promise(resolve => req.session.destroy(() => resolve()));
            res.clearCookie("ispbilling.sid", {
                httpOnly: true,
                sameSite: "lax",
                secure: process.env.COOKIE_SECURE === "true",
                path: "/"
            });
            return isApi
                ? res.status(401).json({ success: false, message: "Your session is no longer valid." })
                : res.redirect("/");
        }

        const user = rows[0];
        const sessionChanged =
            String(req.session.role || "") !== String(user.role || "") ||
            Number(req.session.company_id || 0) !== Number(user.company_id || 0);

        req.session.role = user.role;
        req.session.company_id = user.company_id;

        if (sessionChanged) {
            await new Promise((resolve, reject) => {
                req.session.save(error => error ? reject(error) : resolve());
            });
        }

        if (normalizeAccessRole(user.role) !== "superadmin") {
            return isApi
                ? res.status(403).json({ success: false, message: "Super Admin access required." })
                : res.status(403).type("text").send("Super Admin access required.");
        }

        return next();
    } catch (error) {
        console.error("[Super Admin route guard]", error);
        return res.status(503).send("Unable to verify account permissions. Please try again.");
    }
}

app.use((req, res, next) => {
    if (req.session && req.session.user_id) {
        res.setHeader("Cache-Control", "private, no-store, no-cache, must-revalidate, max-age=0");
        res.setHeader("Pragma", "no-cache");
        res.setHeader("Expires", "0");
        res.vary("Cookie");
    }
    next();
});

app.use(["/super-admin", "/api/super-admin"], requireSuperAdminArea);

app.use(require("./middleware/request-context"));
require("./config/activity-log-patch")(require("./config/database"));


/*
|--------------------------------------------------------------------------
| CSRF TOKEN API
|--------------------------------------------------------------------------
*/

app.get(
    "/api/csrf-token",
    (req, res) => {

        if (
            !req.session ||
            !req.session.user_id
        ) {

            return res.status(401).json({

                success:
                    false,

                message:
                    "Not logged in."

            });

        }


        if (
            !req.session.csrf_token
        ) {

            const crypto =
                require("crypto");

            req.session.csrf_token =
                crypto
                    .randomBytes(32)
                    .toString("hex");

        }


        return res.json({

            success:
                true,

            csrf_token:
                req.session.csrf_token

        });

    }
);
/*
|--------------------------------------------------------------------------
| APP DOWNLOAD & PROMOTION API
|--------------------------------------------------------------------------
| Public download + Super Admin management
*/

app.use(
    "/api/app-download",
    security.publicWebsiteCors(),
    appDownloadRoutes
);
app.use(
    "/api/website-management",
    security.publicWebsiteCors(),
    websiteManagementRoutes
);
app.use(
    "/api/website-support",
    security.publicWebsiteCors(),
    websiteSupportRoutes
);
app.use("/api/super-admin/support-numbers", supportNumbersRoutes);

app.use(
    "/super-admin/website-management",
    requireSoftwareBilling,
    websiteManagementRoutes
);
app.use(
    "/api/website-support",
    security.publicWebsiteCors(),
    websiteSupportRoutes
);
app.use("/api/super-admin/support-numbers", supportNumbersRoutes);
/*
|--------------------------------------------------------------------------
| STATIC FILES
|--------------------------------------------------------------------------
*/

app.use("/api/auth/login", security.authLimiter());
app.use("/api/register", security.authLimiter());

// Serve the AmaderBill favicon on every software page, including /favicon.ico requests.
app.get("/favicon.ico", (req, res) => {
    res.type("image/svg+xml").sendFile(path.join(__dirname, "public", "favicon.svg"));
});

app.use(security.sameOriginGuard);
app.use(security.csrfTokenCheck);

app.use(
    express.static(
        path.join(
            __dirname,
            "public"
        )
    )
);


/*
|--------------------------------------------------------------------------
| AUTH API
|--------------------------------------------------------------------------
*/

app.use(
    "/api/auth",
    authRoutes
);


/*
|--------------------------------------------------------------------------
| MOBILE API (Bearer token; Web session/CSRF à¦¥à§‡à¦•à§‡ à¦†à¦²à¦¾à¦¦à¦¾)
|--------------------------------------------------------------------------
*/

app.use("/api/mobile", mobileRoutes);

/*
|--------------------------------------------------------------------------
| REGISTER API
|--------------------------------------------------------------------------
*/

app.use(
    "/api/register",
    registerRoutes
);


/*
|--------------------------------------------------------------------------
| SOFTWARE BILLING API
|--------------------------------------------------------------------------
*/

app.use(
    "/api/software-billing",
    softwareBillingRoutes
);

app.use("/super-admin/billing-extend", requireSoftwareBilling, billingExtendRoutes);
app.use(
    "/api/olt",
    requireSoftwareBilling,
    oltRoutes
);
app.use(
    "/api/olt-monitor",
    requireSoftwareBilling,
    oltMonitorRoutes
);
/*
|--------------------------------------------------------------------------
| BILLING
|--------------------------------------------------------------------------
*/

app.get("/bill-payment", (req, res) => {
    res.sendFile(
        path.join(__dirname, "views", "billing", "public-bill-pay.html")
    );
});

app.get("/customer-pay-popup", (req, res) => {
    res.sendFile(
        path.join(__dirname, "views", "billing", "payment", "customer-pay.html")
    );
});

app.use(
    "/billing",
    billingRoutes
);

app.use(
    "/api/payment-gateway",
    paymentGatewayRoutes
);

app.use(
    "/api/sms-responder",
    smsResponderRoutes
);

/*
|--------------------------------------------------------------------------
| SUPER ADMIN MANUAL PAYMENT
|--------------------------------------------------------------------------
*/

app.use(
    "/billing/manual",
    billingManualRoutes
);


/*
|--------------------------------------------------------------------------
| SIDEBAR API
|--------------------------------------------------------------------------
*/

app.use(
    "/api/sidebar",
    sidebarRoutes
);


/*
|--------------------------------------------------------------------------
| ADMIN USER ROUTES
|--------------------------------------------------------------------------
*/

app.use(
    "/admin/users",
    requireSoftwareBilling,
    adminUsersRoutes
);

app.use(
    "/super-admin/users",
    requireSoftwareBilling,
    adminUsersRoutes
);


/*
|--------------------------------------------------------------------------
| ADMIN PROFILE
|--------------------------------------------------------------------------
*/

app.use(
    "/admin/profile",
    requireSoftwareBilling,
    adminProfileRoutes
);


/*
|--------------------------------------------------------------------------
| ADMIN PERMISSIONS
|--------------------------------------------------------------------------
*/

app.use(
    "/admin/permissions",
    requireSoftwareBilling,
    adminPermissionsRoutes
);

app.use(
    "/super-admin/permissions",
    requireSoftwareBilling,
    adminPermissionsRoutes
);

app.use(
    "/super-admin/pricing",
    requireSoftwareBilling,
    adminPricingRoutes
);
/*
|--------------------------------------------------------------------------
| AREA API
|--------------------------------------------------------------------------
*/

app.use(
    "/areas",
    requireSoftwareBilling,
    areaRoutes
);


/*
|--------------------------------------------------------------------------
| DASHBOARD API
|--------------------------------------------------------------------------
*/

app.use(
    "/api/dashboard",
    requireSoftwareBilling,
    dashboardRoutes
);


/*
|--------------------------------------------------------------------------
| MIKROTIK ROUTER API
|--------------------------------------------------------------------------
*/

app.use(
    "/api/router",
    requireSoftwareBilling,
    routerRoutes
);

app.use(
    "/api/customer-routers",
    requireSoftwareBilling,
    customerRouterManagementRoutes
);


/*
|--------------------------------------------------------------------------
| CUSTOMER APIs
|--------------------------------------------------------------------------
|
| IMPORTANT:
|
| Bulk Recharge must be registered BEFORE the generic
| customer bulk routes so that:
|
| POST /api/customers/bulk-recharge
|
| reaches:
|
| routes/customers-bulk-recharge.js
|
|--------------------------------------------------------------------------
*/


/*
|--------------------------------------------------------------------------
| BULK RECHARGE
|--------------------------------------------------------------------------
*/

app.use(
    "/api/customers",
    requireSoftwareBilling,
    customerBulkRechargeRoutes
);


/*
|--------------------------------------------------------------------------
| CUSTOMER RECHARGE
|--------------------------------------------------------------------------
*/

app.use(
    "/api/customers",
    requireSoftwareBilling,
    customerRechargeRoutes
);


/*
|--------------------------------------------------------------------------
| CUSTOMER MANAGE
|--------------------------------------------------------------------------
*/

app.use(
    "/api/customers",
    requireSoftwareBilling,
    customerManageRoutes
);


/*
|--------------------------------------------------------------------------
| CUSTOMER BULK
|--------------------------------------------------------------------------
*/

app.use(
    "/api/customers",
    requireSoftwareBilling,
    customerBulkRoutes
);


/*
|--------------------------------------------------------------------------
| CUSTOMER CSV
|--------------------------------------------------------------------------
*/

app.use(
    "/api/customers",
    requireSoftwareBilling,
    customerCsvRoutes
);


/*
|--------------------------------------------------------------------------
| CUSTOMER EXTRAS (Note, Activity Log, Reset Password)
|--------------------------------------------------------------------------
| Must be BEFORE customerRoutes, because customerRoutes has "/:id".
|--------------------------------------------------------------------------
*/

app.use(
    "/api/customers",
    requireSoftwareBilling,
    customerExtrasRoutes
);


/*
|--------------------------------------------------------------------------
| CUSTOMER LIST
|--------------------------------------------------------------------------
*/

app.use(
    "/api/customers",
    requireSoftwareBilling,
    customerRoutes
);


/*
|--------------------------------------------------------------------------
| CUSTOMER ADD
|--------------------------------------------------------------------------
*/

app.use(
    "/api/customers/add",
    requireSoftwareBilling,
    customerAddRoutes
);
/*
|--------------------------------------------------------------------------
| ACTIVE CUSTOMER
|--------------------------------------------------------------------------
*/

app.use(
    "/customers/active-pppoe",
    requireSoftwareBilling,
    activeCustomerRoutes
);


/*
|--------------------------------------------------------------------------
| INTERFACE MONITORING
|--------------------------------------------------------------------------
*/

app.use(
    "/monitoring/interface",
    requireSoftwareBilling,
    interfaceMonitorRoutes
);


/*
|--------------------------------------------------------------------------
| CUSTOMER TRAFFIC MONITORING
|--------------------------------------------------------------------------
*/

app.use(
    "/monitoring/customer-traffic",
    requireSoftwareBilling,
    customerTrafficRoutes
);

app.use(
    "/api/monitoring/customer-traffic",
    requireSoftwareBilling,
    customerTrafficRoutes
);


/*
|--------------------------------------------------------------------------
| NETWORK FAULT MONITORING
|--------------------------------------------------------------------------
*/

app.use(
    "/monitoring",
    requireSoftwareBilling,
    monitoringRoutes
);

app.use(
    "/api/monitoring",
    requireSoftwareBilling,
    monitoringRoutes
);

app.use(
    "/accounts/expenditure",
    requireSoftwareBilling,
    expenditureRoutes
);


/*
|--------------------------------------------------------------------------
| BANDWIDTH
|--------------------------------------------------------------------------
*/
app.use("/api/reseller-portal", requireSoftwareBilling, resellerPortalRoutes);
app.use(
"/api/bandwidth",
 requireSoftwareBilling,
bandwidthRoutes
);
/*
|--------------------------------------------------------------------------
| staff page
|--------------------------------------------------------------------------
*/

app.use(
    "/api/staff",
    requireSoftwareBilling,
    staffRoutes
);
app.use(
    "/api/staff/salary",
    requireSoftwareBilling,
    salaryRoutes
);

app.use(
    "/api/collectors",
    requireSoftwareBilling,
    collectorRoutes
);
app.use(
    "/api/managers",
    requireSoftwareBilling,
    managerRoutes
);

/*
|--------------------------------------------------------------------------
|ai-help
|--------------------------------------------------------------------------
*/
app.use("/api/ai-help", requireSoftwareBilling, aiHelpRoutes);

app.get(
    "/ai-help/settings",
    requireSoftwareBilling,
    (req, res) => {
        if (!isSuperAdmin(req)) {
            return res.status(403).send("AI Help Settings are available to Super Admin only.");
        }
        return res.sendFile(
            path.join(__dirname, "views", "ai-help", "settings.html")
        );
    }
);

app.get(
    ["/ai-help", "/ai-help/chat"],
    requireSoftwareBilling,
    (req, res) => {
        // Company users use the floating AI Help widget; the full chat page
        // is reserved for Super Admin.
        if (!isSuperAdmin(req)) return res.redirect("/dashboard");
        return res.sendFile(
            path.join(__dirname, "views", "ai-help", "chat.html")
        );
    }
);
/*
|--------------------------------------------------------------------------
| PUBLIC WEBSITE & LOGIN PAGE
|--------------------------------------------------------------------------
*/

// Customer Web Portal route.
app.get(["/customer-login", "/customer-portal"], (req, res) => {
    return res.sendFile(path.join(__dirname, "views", "customer-portal", "index.html"));
});

app.get("/", (req, res) => {
    const hostname = (req.hostname || "")
        .toLowerCase()
        .replace(/^www\./, "");

    if (hostname === "amaderbill.com") {
        return res.sendFile(
            path.join(__dirname, "views", "app-download", "index.html")
        );
    }

    return res.sendFile(
        path.join(__dirname, "views", "auth", "login.html")
    );
});
/* PUBLIC WEBSITE PREVIEW (for localhost / XAMPP testing) */
app.get("/site-preview", (req, res) =>
    res.sendFile(path.join(__dirname, "views", "app-download", "index.html"))
);

/* APK MANAGEMENT PAGE (Super Admin) */
app.get(
    "/super-admin/support-numbers",
    requireSoftwareBilling,
    (req, res, next) => {
        const role = String((req.session && req.session.role) || "")
            .trim().toLowerCase().replace(/[\s_-]+/g, "");
        if (role !== "superadmin" || Number(req.session.company_id) !== 8) {
            return res.status(403).send("Super Admin access required.");
        }
        next();
    },
    (req, res) => res.sendFile(
        path.join(__dirname, "views", "admin", "super-admin-support-numbers.html")
    )
);
app.get(
    "/super-admin/apk-management",
    requireSoftwareBilling,
    (req, res, next) => {
        const role = String((req.session && req.session.role) || "")
            .trim().toLowerCase().replace(/[\s_-]+/g, "");
        if (role !== "superadmin") {
            return res.status(403).send("Super Admin access required.");
        }
        next();
    },
    (req, res) => res.sendFile(
        path.join(__dirname, "views", "admin", "apk-management.html")
    )
);

/* PAYMENT REVIEW + ANDROID SMS INBOX (Super Admin) */
app.get(
    "/payment-review",
    requireSoftwareBilling,
    (req, res, next) => {
        const role = String((req.session && req.session.role) || "")
            .trim().toLowerCase().replace(/[\s_-]+/g, "");
        if (role !== "superadmin") {
            return res.status(403).send("Super Admin access required.");
        }
        next();
    },
    (req, res) => res.sendFile(
        path.join(__dirname, "views", "billing", "payment", "payment-review.html")
    )
);
/*
|--------------------------------------------------------------------------
| REGISTER PAGE
|--------------------------------------------------------------------------
*/

app.get(
    "/register",
    (req, res) => {

        return res.sendFile(
            path.join(
                __dirname,
                "views",
                "auth", "register.html"
            )
        );

    }
);

/*
|--------------------------------------------------------------------------
| FORGOT PASSWORD PAGE
|--------------------------------------------------------------------------
*/

app.get(
    "/forgot",
    (req, res) => {

        return res.sendFile(
            path.join(
                __dirname,
                "views",
                "auth",
                "forgot.html"
            )
        );

    }
);
/*
|--------------------------------------------------------------------------
| SOFTWARE BILLING PAGE
|--------------------------------------------------------------------------
*/

app.get(
    "/super-admin/package-upgrades",
    requireSoftwareBilling,
    (req, res) => {
        if (!req.session || !req.session.user_id) {
            return res.redirect("/");
        }

        const role = String(req.session.role || "")
            .trim()
            .toLowerCase()
            .replace(/[\s_-]+/g, "");

        if (role !== "superadmin") {
            return res.status(403).send("Super Admin access required.");
        }

        return res.sendFile(
            path.join(
                __dirname,
                "views",
                "software-billing",
                "super-admin-package-upgrades.html"
            )
        );
    }
);

app.get(
    "/software-billing/upgrade",
    (req, res) => {
        if (!req.session || !req.session.user_id) {
            return res.redirect("/");
        }

        return res.sendFile(
            path.join(
                __dirname,
                "views",
                "software-billing",
                "package-upgrade.html"
            )
        );
    }
);

app.get(
    "/software-billing",
    (req, res) => {
        if (!req.session || !req.session.user_id) {
            return res.redirect("/");
        }

        const role = String(req.session.role || "")
            .trim()
            .toLowerCase()
            .replace(/[\s_-]+/g, "");

        const page = role === "superadmin"
            ? "super-admin-package-upgrades.html"
            : "software-billing.html";

        return res.sendFile(
            path.join(__dirname, "views", "software-billing", page)
        );
    }
);


/*
|--------------------------------------------------------------------------
| SOFTWARE BILLING RECEIPT PAGE
|--------------------------------------------------------------------------
*/

app.get(
    "/software-billing/receipt",
    (req, res) => {

        if (
            !req.session ||
            !req.session.user_id
        ) {

            return res.redirect("/");

        }

        return res.sendFile(
            path.join(
                __dirname,
                "views",
                "software-billing",
                "software-billing-receipt.html"
            )
        );

    }
);


/*
|--------------------------------------------------------------------------
| DASHBOARD
|--------------------------------------------------------------------------
*/

app.get(
    "/dashboard",
    requireSoftwareBilling,
    (req, res) => {

        return res.sendFile(
            path.join(
                __dirname,
                "views",
                "dashboard", "dashboard.html"
            )
        );

    }
);


/*
|--------------------------------------------------------------------------
| MIKROTIK ROUTER MANAGER
|--------------------------------------------------------------------------
*/

app.get(
    "/customer-routers",
    requireSoftwareBilling,
    requireAuth,
    requirePermission("customer_list"),
    (req, res) => {
        const role = String((req.user && req.user.role) || (req.session && req.session.role) || "")
            .trim().toLowerCase().replace(/[\\s_-]+/g, "");
        if (!["superadmin", "admin", "companyadmin", "owner", "manager"].includes(role)) {
            return res.status(403).send("Customer Router Management access denied.");
        }
        const page = path.join(__dirname, "views", "router-management", "customer-routers.html");
        return res.sendFile(page, {
            headers: { "Cache-Control": "no-store" }
        });
    }
);

app.get(
    "/mikrotik",
    requireSoftwareBilling,
    (req, res) => {

        const routerId =
            Number(
                req.query.id || 0
            );


        if (
            Number.isInteger(routerId) &&
            routerId > 0
        ) {

            return res.sendFile(
                path.join(
                    __dirname,
                    "views",
                    "mikrotik",
                    "mikrotik-config.html"
                )
            );

        }


        return res.sendFile(
            path.join(
                __dirname,
                "views",
                "mikrotik",
                "router-index.html"
            )
        );

    }
);


app.get(
    "/mikrotik/cross-customer",
    requireSoftwareBilling,
    (req, res) => {

        return res.sendFile(
            path.join(
                __dirname,
                "views",
                "mikrotik",
                "cross-customer.html"
            )
        );

    }
);


/*
|--------------------------------------------------------------------------
| CUSTOMERS PAGE
|--------------------------------------------------------------------------
*/

app.get(
    "/customers",
    requireSoftwareBilling,
    (req, res) => {

        return res.sendFile(
            path.join(
                __dirname,
                "views",
                "customers", "customers.html"
            )
        );

    }
);


/*
|--------------------------------------------------------------------------
| CUSTOMER ADD PAGE
|--------------------------------------------------------------------------
*/

app.get(
    "/customers/add",
    requireSoftwareBilling,
    (req, res) => {

        return res.sendFile(
            path.join(
                __dirname,
                "views",
                "customers", "customer-add.html"
            )
        );

    }
);
app.get(
    "/customers/add/modal",
    requireSoftwareBilling,
    (req, res) => {
        res.sendFile(
            path.join(
                __dirname,
                "views",
                "customers", "customer-add.html"
            )
        );
    }
);

/*
|--------------------------------------------------------------------------
| SUPER ADMIN - NOTICE / UPDATE
|--------------------------------------------------------------------------
*/

/* Notice Board (Super Admin) */
app.use(
    "/super-admin/notices",
    requireSoftwareBilling,
    noticeRoutes.admin
);

app.use(
    "/api/notices",
    requireSoftwareBilling,
    noticeRoutes.active
);

app.get(
    "/super-admin/updates",
    requireSoftwareBilling,
    (req, res) => {

        return res.status(501).send(
            "Software Updates module is not implemented yet."
        );

    }
);

app.get(
    "/super-admin/upgrade",
    requireSoftwareBilling,
    (req, res) => {

        return res.status(501).send(
            "Software Upgrade module is not implemented yet."
        );

    }
);

/*
|--------------------------------------------------------------------------
| SUPPORT
|--------------------------------------------------------------------------
*/

const supportRoutes = require("./routes/support/support.routes");
app.use("/api/support", requireSoftwareBilling, supportRoutes);
app.use("/api/customer-notifications/public", customerNotificationPublicRoutes);
app.use("/api/customer-notifications", requireSoftwareBilling, customerNotificationRoutes);

app.get("/customer-notifications", requireSoftwareBilling, (req, res) => {
    return res.sendFile(path.join(__dirname, "views", "notifications", "customer-notifications.html"));
});

app.get("/support", requireSoftwareBilling, (req, res) => {
    return res.sendFile(path.join(__dirname, "views", "support", "tickets.html"));
});

app.get("/support/tickets", requireSoftwareBilling, (req, res) => {
    return res.sendFile(path.join(__dirname, "views", "support", "tickets.html"));
});

app.get("/support/numbers", requireSoftwareBilling, (req, res) => {
    return res.sendFile(path.join(__dirname, "views", "support", "support-numbers.html"));
});

app.get("/support/package-change", requireSoftwareBilling, (req, res) => {
    return res.sendFile(path.join(__dirname, "views", "support", "package-change.html"));
});
/*
|--------------------------------------------------------------------------
| OLT
|--------------------------------------------------------------------------
*/

app.get(
    "/olt",
    requireSoftwareBilling,
    (req, res) => {
        return res.sendFile(
            path.join(
                __dirname,
                "views",
                "olt",
                "olt-list.html"
            )
        );
    }
);

app.get(
    "/olt/onu",
    requireSoftwareBilling,
    (req, res) => {
        return res.sendFile(
            path.join(
                __dirname,
                "views",
                "olt",
                "olt-users.html"
            )
        );
    }
);
app.get(
    "/olt_monitoring",
    requireSoftwareBilling,
    (req, res) => {
        res.sendFile(
            require("path").join(
                __dirname,
                "views",
                "olt",
                "olt_monitoring.html"
            )
        );
    }
);

/*
|--------------------------------------------------------------------------
| AREA PAGE
|--------------------------------------------------------------------------
*/



/*
|--------------------------------------------------------------------------
| ACTIVE PPPoE
|--------------------------------------------------------------------------
*/

app.get(
    "/customers/active-pppoe",
    requireSoftwareBilling,
    (req, res) => {

        return res.sendFile(
            path.join(
                __dirname,
                "views",
                "customers", "customers.html"
            )
        );

    }
);


/*
|--------------------------------------------------------------------------
| OTHER CUSTOMERS
|--------------------------------------------------------------------------
*/

app.get(
    "/customers/other",
    requireSoftwareBilling,
    (req, res) => {

        return res.sendFile(
            path.join(
                __dirname,
                "views",
                "customers", "other-customer.html"
            )
        );

    }
);


/*
|--------------------------------------------------------------------------
| REPORTS
|--------------------------------------------------------------------------
*/

app.use(
    "/reports",
    requireSoftwareBilling,
    reportsRoutes
);


/*
|--------------------------------------------------------------------------
| STAFF
|--------------------------------------------------------------------------
*/

app.get(
    "/staff/manager",
    requireSoftwareBilling,
    (req, res) => {
        return res.sendFile(
            path.join(
                __dirname,
                "views",
                "staff",
                "manager",
                "manager.html"
            )
        );
    }
);
/*
|--------------------------------------------------------------------------
| STAFF SALARY PAGE
|--------------------------------------------------------------------------
*/

app.get(
    "/staff/salary",
    requireSoftwareBilling,
    (req, res) => {

        return res.sendFile(
            path.join(
                __dirname,
                "views",
                "staff",
                "salary",
                "employee-salary.html"
            )
        );

    }
);
app.get(
    "/staff/collector",
    requireSoftwareBilling,
    (req, res) => {
        return res.sendFile(
            path.join(
                __dirname,
                "views",
                "staff",
                "collector",
                "collector.html"
            )
        );
    }
);

app.get(
    ["/staff/employee", "/staff/employee/employee.html"],
    requireSoftwareBilling,
    (req, res) => {
        return res.sendFile(
            path.join(__dirname, "views", "staff", "employee", "employee.html")
        );
    }
);


/*
|--------------------------------------------------------------------------
| RESELLER
|--------------------------------------------------------------------------
*/

app.get(
    "/reseller",
    requireSoftwareBilling,
    (req, res) => res.sendFile(path.join(__dirname, "views", "reseller", "reseller.html"))
);

app.get(
    "/reseller/recharge",
    requireSoftwareBilling,
    (req, res) => res.sendFile(path.join(__dirname, "views", "reseller", "recharge.html"))
);

app.get(
    "/reseller/sms",
    requireSoftwareBilling,
    (req, res) => res.sendFile(path.join(__dirname, "views", "reseller", "sms-request.html"))
);

app.get(
    "/reseller/withdrawal",
    requireSoftwareBilling,
    (req, res) => res.sendFile(path.join(__dirname, "views", "reseller", "withdrawal.html"))
);
/*

/*
|--------------------------------------------------------------------------
| BANDWIDTH
|--------------------------------------------------------------------------
*/

app.get(
    ["/bandwidth", "/bandwidth/bandwidth"],
    requireSoftwareBilling,
    (req, res) => {
        return res.sendFile(
            path.join(__dirname, "views", "bandwidth", "bandwidth.html")
        );
    }
);

app.get(
    "/bandwidth/reseller",
    requireSoftwareBilling,
    (req, res) => {
        return res.sendFile(
            path.join(__dirname, "views", "bandwidth", "reseller.html")
        );
    }
);

app.get(
    "/bandwidth/collection",
    requireSoftwareBilling,
    (req, res) => {
        return res.sendFile(
            path.join(__dirname, "views", "bandwidth", "collection.html")
        );
    }
);
/*
|--------------------------------------------------------------------------
| MESSAGE
|--------------------------------------------------------------------------
*/

app.use(
    "/api/message",
    requireSoftwareBilling,
    messageRoutes
);

app.get(
    "/message/send",
    requireSoftwareBilling,
    (req, res) => {

        if (!req.session || !req.session.user_id) {
            return res.redirect("/");
        }

        return res.sendFile(
            path.join(__dirname, "views", "message", "send.html")
        );

    }
);

app.get(
    "/message/template",
    requireSoftwareBilling,
    (req, res) => {

        if (!req.session || !req.session.user_id) {
            return res.redirect("/");
        }

        return res.sendFile(
            path.join(__dirname, "views", "message", "template.html")
        );

    }
);

app.get(
    "/message/log",
    requireSoftwareBilling,
    (req, res) => {

        if (!req.session || !req.session.user_id) {
            return res.redirect("/");
        }

        return res.sendFile(
            path.join(__dirname, "views", "message", "log.html")
        );

    }
);

/*
|--------------------------------------------------------------------------
| ACCOUNTS
|--------------------------------------------------------------------------
*/

app.get(
    "/customer-portal",
    (req, res) => res.sendFile(path.join(__dirname, "views", "customer-portal", "index.html"))
);

app.get(
    "/pay",
    (req, res) => {
        return res.sendFile(
            path.join(
                __dirname,
                "views",
                "billing",
                "public-bill-pay.html"
            )
        );
    }
);

app.get(
    "/help/tutorials",
    requireSoftwareBilling,
    (req, res) => {
        return res.sendFile(
            path.join(
                __dirname,
                "views",
                "help",
                "tutorials.html"
            )
        );
    }
);


/*
|--------------------------------------------------------------------------
| AMADERBILL SUPPORT PAGES
|--------------------------------------------------------------------------
| Support Portal à¦à¦¬à¦‚ Support Numbers-à¦à¦° à¦†à¦²à¦¾à¦¦à¦¾ URL
*/

// Support Portal Page
app.get(
    "/amaderbill-support/support-portal",
    requireSoftwareBilling,
    (req, res) => {
        return res.sendFile(
            path.join(
                __dirname,
                "views",
                "amaderbill-support",
                "support-portal.html"
            )
        );
    }
);

// Support Numbers Page
app.get(
    "/amaderbill-support/amaderbill-numbers",
    requireSoftwareBilling,
    (req, res) => {
        return res.sendFile(
            path.join(
                __dirname,
                "views",
                "amaderbill-support",
                "amaderbill-numbers.html"
            )
        );
    }
);


/*
|--------------------------------------------------------------------------
| ACCOUNTS INVOICES
|--------------------------------------------------------------------------
*/

app.get(
    "/accounts/invoices",
    requireSoftwareBilling,
    (req, res) => {
        return res.sendFile(
            path.join(
                __dirname,
                "views",
                "billing",
                "invoices",
                "billing-invoices.html"
            )
        );
    }
);

/*
|--------------------------------------------------------------------------
| ACTIVITY LOG
|--------------------------------------------------------------------------
*/

app.use(
    "/activity",
    requireSoftwareBilling,
    activityLogRoutes
);



/*
|--------------------------------------------------------------------------
| TUTORIAL
|--------------------------------------------------------------------------
*/

// Tutorial Page
app.get(
    "/tutorial",
    requireSoftwareBilling,
    (req, res) => {
        return res.sendFile(
            path.join(
                __dirname,
                "views",
                "help",
                "tutorials.html"
            )
        );
    }
);

// Legacy Tutorial URL
app.get(
    "/help/tutorials",
    requireSoftwareBilling,
    (req, res) => {
        return res.sendFile(
            path.join(
                __dirname,
                "views",
                "help",
                "tutorials.html"
            )
        );
    }
);


// CENTRAL ERROR HANDLER
app.use((err, req, res, next) => {
    const diagnostic = {
        method: req.method,
        path: req.originalUrl || req.path,
        name: err.name || "Error",
        code: err.code || null,
        errno: err.errno || null,
        sqlState: err.sqlState || null,
        sqlMessage: err.sqlMessage || null,
        message: err.message || "Unknown error",
        stack: err.stack || null
    };

    // Keep the original technical error in server logs for diagnosis.
    console.error("[APP ERROR]", diagnostic);

    if (res.headersSent) return next(err);

    let status = Number(err.status || err.statusCode) || 500;
    let code = "INTERNAL_SERVER_ERROR";
    let message = "Internal Server Error";

    if (err.code === "ER_DUP_ENTRY") {
        status = 409;
        code = "DUPLICATE_ENTRY";
        message = "Duplicate entry";
    } else if (
        err.code === "ER_NO_REFERENCED_ROW_2" ||
        err.code === "ER_ROW_IS_REFERENCED_2"
    ) {
        status = 409;
        code = "DATABASE_RELATION_ERROR";
        message = "Database relation constraint violation";
    } else if (
        err.code === "ECONNREFUSED" ||
        err.code === "PROTOCOL_CONNECTION_LOST" ||
        err.code === "ETIMEDOUT"
    ) {
        status = 503;
        code = "DATABASE_CONNECTION_ERROR";
        message = "Database connection failed";
    } else if (status === 401) {
        code = "UNAUTHORIZED";
        message = "Unauthorized";
    } else if (status === 403) {
        code = "FORBIDDEN";
        message = "Forbidden";
    } else if (status === 400) {
        code = "BAD_REQUEST";
        message = "Bad Request";
    }

    if (status < 400 || status > 599) status = 500;

    const payload = {
        success: false,
        code,
        errorCode: err.code || null,
        message
    };

    // Detailed diagnostics are available only outside production.
    if (process.env.NODE_ENV !== "production") {
        payload.details = {
            error: err.message || null,
            sqlMessage: err.sqlMessage || null,
            sqlState: err.sqlState || null,
            errno: err.errno || null
        };
    }

    if (req.path.startsWith("/api/")) {
        return res.status(status).json(payload);
    }

    return res.status(status).send(
        process.env.NODE_ENV === "production"
            ? message
            : `${message}: ${err.message || "Unknown error"}`
    );
});


// 404 HANDLER
app.use((req, res) => {
    if (req.path.startsWith("/api/")) {
        return res.status(404).json({
            success: false,
            code: "API_ROUTE_NOT_FOUND",
            message: "API endpoint à¦ªà¦¾à¦“à¦¯à¦¼à¦¾ à¦¯à¦¾à¦¯à¦¼à¦¨à¦¿à¥¤"
        });
    }

    return res.status(404).send("à¦à¦‡ à¦ªà§‡à¦œà¦Ÿà¦¿ à¦ªà¦¾à¦“à¦¯à¦¼à¦¾ à¦¯à¦¾à¦¯à¦¼à¦¨à¦¿à¥¤");
});

/*
|--------------------------------------------------------------------------
| SERVER
|--------------------------------------------------------------------------
*/

const PORT =
    process.env.PORT ||
    5500;


monthlyBilling.start();
customerAutoExpireJob.start();     // <-- à¦à¦‡ à¦²à¦¾à¦‡à¦¨à¦Ÿà¦¾ à¦¨à¦¤à§à¦¨
customerDueReminderJob.start();


app.listen(
    PORT,
    "0.0.0.0",
    () => {

        console.log(
            "================================"
        );

        console.log(
            "ISP Billing Node.js Server"
        );

        console.log(
            `http://localhost:${PORT}`
        );

        console.log(
            "MySQL Session Store: ENABLED"
        );

        console.log(
            "Software Billing Gate: ENABLED"
        );

        console.log(
            "================================"
        );

    }
);


