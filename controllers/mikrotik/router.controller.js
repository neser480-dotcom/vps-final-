"use strict";

const db =
    require("../../config/database");

const mt =
    require("../../services/mikrotik/mikrotik.service");

const {
    RouterOSAPI
} = require("../../services/mikrotik/routeros-client");


/*
|--------------------------------------------------------------------------
| AUTH USER
|--------------------------------------------------------------------------
*/

function getAuthUser(req) {

    const session =
        req.session || {};

    const user =
        req.user || {};


    const role =
        String(
            user.role ||
            session.role ||
            ""
        )
        .trim()
        .toLowerCase();


    const companyId =
        Number(
            user.company_id ??
            session.company_id ??
            0
        );


    const userId =
        Number(
            user.id ??
            user.user_id ??
            session.user_id ??
            0
        );


    return {

        id: userId,

        user_id: userId,

        username:
            user.username ||
            session.username ||
            "",

        fullname:
            user.fullname ||
            session.fullname ||
            "",

        email:
            user.email ||
            session.email ||
            "",

        mobile:
            user.mobile ||
            session.mobile ||
            "",

        role,

        company_id:
            companyId,

        is_super_admin:
            role === "super_admin",

        company_scope:
            session.company_scope ??
            companyId

    };
}


/*
|--------------------------------------------------------------------------
| QUERY HELPER
|--------------------------------------------------------------------------
*/

async function query(
    sql,
    params = []
) {

    const [
        rows
    ] =
        await db.execute(
            sql,
            params
        );

    return rows;
}


/*
|--------------------------------------------------------------------------
| GET ROUTER
|--------------------------------------------------------------------------
*/

async function getRouter(
    req,
    id
) {

    const user =
        getAuthUser(req);


    let sql = `
        SELECT
            id,
            company_id,
            name,
            ip,
            username,
            password,
            port,
            use_ssl,
            timeout
        FROM mikrotik_servers
        WHERE id = ?
    `;


    const params = [
        id
    ];


    if (
        !user.is_super_admin
    ) {

        sql += `
            AND company_id = ?
        `;

        params.push(
            user.company_id
        );

    }


    sql += `
        LIMIT 1
    `;


    const rows =
        await query(
            sql,
            params
        );


    return rows[0] || null;
}


/*
|--------------------------------------------------------------------------
| LIST
|--------------------------------------------------------------------------
*/

async function list(
    req,
    res
) {

    try {

        const user =
            getAuthUser(req);


        let sql = `
            SELECT
                id,
                company_id,
                name,
                ip,
                username,
                port,
                use_ssl,
                timeout
            FROM mikrotik_servers
        `;


        const params = [];


        if (
            !user.is_super_admin
        ) {

            if (
                user.company_id <= 0
            ) {

                return res.status(403).json({

                    status: false,

                    success: false,

                    message:
                        "Company access is not configured for this account."

                });

            }


            sql += `
                WHERE company_id = ?
            `;

            params.push(
                user.company_id
            );

        }


        sql += `
            ORDER BY id DESC
        `;


        const rows =
            await query(
                sql,
                params
            );


        return res.json({

            status: true,

            success: true,

            routers: rows,

            total:
                rows.length

        });

    } catch (error) {

        console.error(
            "Router list error:",
            error
        );


        return res.status(500).json({

            status: false,

            success: false,

            message:
                "Failed to load routers."

        });

    }

}


/*
|--------------------------------------------------------------------------
| CREATE
|--------------------------------------------------------------------------
*/

async function create(
    req,
    res
) {

    try {

        const user =
            getAuthUser(req);


        if (
            ![
                "super_admin",
                "admin",
                "manager"
            ].includes(
                user.role
            )
        ) {

            return res.status(403).json({

                status: false,

                success: false,

                message:
                    "You do not have permission to add routers."

            });

        }


        const {

            name = "",

            ip = "",

            username = "",

            password = "",

            port = 8728,

            use_ssl = 0,

            timeout = 10

        } =
            req.body || {};


        if (
            !String(name).trim() ||
            !String(ip).trim() ||
            !String(username).trim() ||
            !String(password)
        ) {

            return res.status(400).json({

                status: false,

                success: false,

                message:
                    "Router name, IP, username and password are required."

            });

        }


        const companyId =
            user.is_super_admin
                ? Number(
                    req.body.company_id ||
                    0
                )
                : user.company_id;


        if (
            !user.is_super_admin &&
            companyId <= 0
        ) {

            return res.status(403).json({

                status: false,

                success: false,

                message:
                    "Company access is not configured."

            });

        }


        if (
            user.is_super_admin &&
            companyId <= 0
        ) {

            return res.status(400).json({

                status: false,

                success: false,

                message:
                    "Company ID is required for Super Admin."

            });

        }


        const result =
            await query(
                `
                INSERT INTO mikrotik_servers
                (
                    company_id,
                    name,
                    ip,
                    username,
                    password,
                    port,
                    use_ssl,
                    timeout
                )
                VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                `,
                [

                    companyId,

                    String(name).trim(),

                    String(ip).trim(),

                    String(username).trim(),

                    String(password),

                    Number(port || 8728),

                    Number(use_ssl || 0),

                    Number(timeout || 10)

                ]
            );


        return res.json({

            status: true,

            success: true,

            message:
                "Router added successfully.",

            id:
                result.insertId

        });

    } catch (error) {

        console.error(
            "Router create error:",
            error
        );


        return res.status(500).json({

            status: false,

            success: false,

            message:
                "Failed to add router."

        });

    }

}


/*
|--------------------------------------------------------------------------
| UPDATE
|--------------------------------------------------------------------------
*/

async function update(
    req,
    res
) {

    try {

        const user =
            getAuthUser(req);


        if (
            ![
                "super_admin",
                "admin",
                "manager"
            ].includes(
                user.role
            )
        ) {

            return res.status(403).json({

                status: false,

                success: false,

                message:
                    "You do not have permission to edit routers."

            });

        }


        const id =
            Number(
                req.params.id
            );


        if (
            !Number.isInteger(id) ||
            id <= 0
        ) {

            return res.status(400).json({

                status: false,

                success: false,

                message:
                    "Invalid router ID."

            });

        }


        const router =
            await getRouter(
                req,
                id
            );


        if (!router) {

            return res.status(404).json({

                status: false,

                success: false,

                message:
                    "Router not found or access denied."

            });

        }


        const {

            name = "",

            ip = "",

            username = "",

            password = "",

            port = 8728,

            use_ssl = 0,

            timeout = 10

        } =
            req.body || {};


        if (
            !String(name).trim() ||
            !String(ip).trim() ||
            !String(username).trim()
        ) {

            return res.status(400).json({

                status: false,

                success: false,

                message:
                    "Router name, IP and username are required."

            });

        }


        if (
            String(password).length > 0
        ) {

            await query(
                `
                UPDATE mikrotik_servers
                SET
                    name = ?,
                    ip = ?,
                    username = ?,
                    password = ?,
                    port = ?,
                    use_ssl = ?,
                    timeout = ?
                WHERE id = ?
                `,
                [

                    String(name).trim(),

                    String(ip).trim(),

                    String(username).trim(),

                    String(password),

                    Number(port || 8728),

                    Number(use_ssl || 0),

                    Number(timeout || 10),

                    id

                ]
            );

        } else {

            await query(
                `
                UPDATE mikrotik_servers
                SET
                    name = ?,
                    ip = ?,
                    username = ?,
                    port = ?,
                    use_ssl = ?,
                    timeout = ?
                WHERE id = ?
                `,
                [

                    String(name).trim(),

                    String(ip).trim(),

                    String(username).trim(),

                    Number(port || 8728),

                    Number(use_ssl || 0),

                    Number(timeout || 10),

                    id

                ]
            );

        }


        return res.json({

            status: true,

            success: true,

            message:
                "Router updated successfully."

        });

    } catch (error) {

        console.error(
            "Router update error:",
            error
        );


        return res.status(500).json({

            status: false,

            success: false,

            message:
                "Failed to update router."

        });

    }

}


/*
|--------------------------------------------------------------------------
| DELETE
|--------------------------------------------------------------------------
*/

async function remove(
    req,
    res
) {

    try {

        const user =
            getAuthUser(req);


        if (
            ![
                "super_admin",
                "admin"
            ].includes(
                user.role
            )
        ) {

            return res.status(403).json({

                status: false,

                success: false,

                message:
                    "You do not have permission to delete routers."

            });

        }


        const id =
            Number(
                req.params.id
            );


        if (
            !Number.isInteger(id) ||
            id <= 0
        ) {

            return res.status(400).json({

                status: false,

                success: false,

                message:
                    "Invalid router ID."

            });

        }


        const router =
            await getRouter(
                req,
                id
            );


        if (!router) {

            return res.status(404).json({

                status: false,

                success: false,

                message:
                    "Router not found or access denied."

            });

        }


        await query(
            `
            DELETE FROM mikrotik_servers
            WHERE id = ?
            `,
            [
                id
            ]
        );


        return res.json({

            status: true,

            success: true,

            message:
                "Router deleted successfully."

        });

    } catch (error) {

        console.error(
            "Router delete error:",
            error
        );


        return res.status(500).json({

            status: false,

            success: false,

            message:
                "Failed to delete router."

        });

    }

}


/*
|--------------------------------------------------------------------------
| DASHBOARD STATUS
|--------------------------------------------------------------------------
*/

async function dashboardStatus(req, res) {
    try {
        const id = Number(req.params.id);

        if (!Number.isInteger(id) || id <= 0) {
            return res.status(400).json({
                status: false,
                success: false,
                message: "Invalid router ID."
            });
        }

        const router = await getRouter(req, id);

        if (!router) {
            return res.status(404).json({
                status: false,
                success: false,
                message: "Router not found or access denied."
            });
        }

        const result = await mt.dashboardStatus(router);

        return res.json({
            status: true,
            success: true,
            pppoe_total: result.pppoe_total,
            active_total: result.active_total
        });
    } catch (error) {
        console.error("Dashboard MikroTik status error:", error);

        return res.status(500).json({
            status: false,
            success: false,
            message: error.message || "Failed to load MikroTik dashboard status."
        });
    }
}


/*
|--------------------------------------------------------------------------
| CHECK CONNECTION
|--------------------------------------------------------------------------
*/

async function check(
    req,
    res
) {

    try {

        const id =
            Number(
                req.params.id
            );


        if (
            !Number.isInteger(id) ||
            id <= 0
        ) {

            return res.status(400).json({

                status: false,

                success: false,

                message:
                    "Invalid router ID."

            });

        }


        const router =
            await getRouter(
                req,
                id
            );


        if (!router) {

            return res.status(404).json({

                status: false,

                success: false,

                message:
                    "Router not found or access denied."

            });

        }


        const result =
            await mt.status(
                router
            );


        return res.json({

            status: true,

            success: true,

            router: {

                id:
                    router.id,

                name:
                    router.name,

                ip:
                    router.ip,

                username:
                    router.username,

                port:
                    router.port

            },

            identity:
                result.identity,

            resource:
                result.resource,

            pppoe_total:
                result.pppoe_total,

            active_total:
                result.active_total,

            profile_total:
                result.profile_total,

            checked_at:
                new Date().toISOString()

        });

    } catch (error) {

        console.error(
            "Router check error:",
            error
        );


        return res.json({

            status: false,

            success: false,

            message:
                error.message ||
                "MikroTik connection failed."

        });

    }

}


/*
|--------------------------------------------------------------------------
| HISTORY
|--------------------------------------------------------------------------
*/

async function history(
    req,
    res
) {

    try {

        const id =
            Number(
                req.params.id
            );


        const router =
            await getRouter(
                req,
                id
            );


        if (!router) {

            return res.status(404).json({

                status: false,

                success: false,

                message:
                    "Router not found or access denied."

            });

        }


        const result =
            await mt.status(
                router
            );


        const resource =
            result.resource || {};


        return res.json({

            status: true,

            success: true,

            router: {

                id:
                    router.id,

                name:
                    router.name,

                ip:
                    router.ip,

                username:
                    router.username,

                port:
                    router.port

            },

            identity:
                result.identity,

            resource,

            checked_at:
                new Date().toISOString()

        });

    } catch (error) {

        console.error(
            "Router history error:",
            error
        );


        return res.status(500).json({

            status: false,

            success: false,

            message:
                error.message ||
                "Unable to load router details."

        });

    }

}


/*
|--------------------------------------------------------------------------
| PACKAGES
|--------------------------------------------------------------------------
*/

async function packages(
    req,
    res
) {

    try {

        const id =
            Number(
                req.params.id
            );


        if (
            !Number.isInteger(id) ||
            id <= 0
        ) {

            return res.status(400).json({

                status: false,

                success: false,

                message:
                    "Invalid router ID."

            });

        }


        const router =
            await getRouter(
                req,
                id
            );


        if (!router) {

            return res.status(404).json({

                status: false,

                success: false,

                message:
                    "Router not found."

            });

        }


        const rows =
            await query(
                `
                SELECT
                    id,
                    company_id,
                    router_id,
                    profile_id,
                    package_name,
                    alias_name,
                    price
                FROM mikrotik_packages
                WHERE router_id = ?
                AND company_id = ?
                ORDER BY id DESC
                `,
                [
                    id,
                    router.company_id
                ]
            );


        return res.json({

            status: true,

            success: true,

            packages: rows,

            total:
                rows.length

        });

    } catch (error) {

        console.error(
            "Router packages error:",
            error
        );


        return res.status(500).json({

            status: false,

            success: false,

            message:
                "Failed to load packages."

        });

    }

}


/*
|--------------------------------------------------------------------------
| PACKAGE SYNC
|--------------------------------------------------------------------------
*/

async function packageSync(
    req,
    res
) {

    try {

        const id =
            Number(
                req.params.id
            );


        if (
            !Number.isInteger(id) ||
            id <= 0
        ) {

            return res.status(400).json({

                status: false,

                success: false,

                message:
                    "Invalid router ID."

            });

        }


        const router =
            await getRouter(
                req,
                id
            );


        if (!router) {

            return res.status(404).json({

                status: false,

                success: false,

                message:
                    "Router not found."

            });

        }


        const profiles =
            await mt.profiles(
                router
            );


        if (
            !Array.isArray(
                profiles
            )
        ) {

            return res.status(500).json({

                status: false,

                success: false,

                message:
                    "MikroTik did not return valid PPP profiles."

            });

        }


        let synced = 0;

        let created = 0;

        let updated = 0;


        for (
            const profile of profiles
        ) {

            const profileId =
                String(
                    profile[".id"] ||
                    ""
                ).trim();


            const packageName =
                String(
                    profile.name ||
                    ""
                ).trim();


            if (!profileId) {

                continue;

            }


            if (!packageName) {

                continue;

            }


            const existing =
                await query(
                    `
                    SELECT
                        id,
                        price,
                        alias_name
                    FROM mikrotik_packages
                    WHERE router_id = ?
                    AND company_id = ?
                    AND profile_id = ?
                    LIMIT 1
                    `,
                    [
                        id,
                        router.company_id,
                        profileId
                    ]
                );


            if (
                existing.length
            ) {

                await query(
                    `
                    UPDATE mikrotik_packages
                    SET
                        profile_id = ?,
                        package_name = ?
                    WHERE id = ?
                    AND router_id = ?
                    AND company_id = ?
                    `,
                    [

                        profileId,

                        packageName,

                        existing[0].id,

                        id,

                        router.company_id

                    ]
                );


                updated++;

            } else {

                await query(
                    `
                    INSERT INTO mikrotik_packages
                    (
                        company_id,
                        router_id,
                        profile_id,
                        package_name,
                        alias_name,
                        price
                    )
                    VALUES (?, ?, ?, ?, ?, ?)
                    `,
                    [

                        router.company_id,

                        id,

                        profileId,

                        packageName,

                        packageName,

                        0

                    ]
                );


                created++;

            }


            synced++;

        }


        return res.json({

            status: true,

            success: true,

            message:
                "Package sync completed.",

            synced,

            created,

            updated

        });

    } catch (error) {

        console.error(
            "Package sync error:",
            error
        );


        return res.status(500).json({

            status: false,

            success: false,

            message:
                error.message ||
                "Package sync failed."

        });

    }

}


/*
|--------------------------------------------------------------------------
| PACKAGE UPDATE
|--------------------------------------------------------------------------
*/

async function packageUpdate(
    req,
    res
) {

    try {

        const user =
            getAuthUser(req);


        const id =
            Number(
                req.params.id
            );


        if (
            !Number.isInteger(id) ||
            id <= 0
        ) {

            return res.status(400).json({

                status: false,

                success: false,

                message:
                    "Invalid package ID."

            });

        }


        if (
            ![
                "super_admin",
                "admin",
                "manager"
            ].includes(
                user.role
            )
        ) {

            return res.status(403).json({

                status: false,

                success: false,

                message:
                    "You do not have permission to edit packages."

            });

        }


        const {

            package_name,

            alias_name,

            price

        } =
            req.body || {};


        if (
            !String(
                package_name || ""
            ).trim()
        ) {

            return res.status(400).json({

                status: false,

                success: false,

                message:
                    "Package name is required."

            });

        }


        let findSql = `
            SELECT
                id,
                company_id,
                router_id,
                profile_id,
                package_name,
                alias_name,
                price
            FROM mikrotik_packages
            WHERE id = ?
        `;


        const findParams = [
            id
        ];


        if (
            !user.is_super_admin
        ) {

            findSql += `
                AND company_id = ?
            `;

            findParams.push(
                user.company_id
            );

        }


        findSql += `
            LIMIT 1
        `;


        const packageRows =
            await query(
                findSql,
                findParams
            );


        if (
            !packageRows.length
        ) {

            return res.status(404).json({

                status: false,

                success: false,

                message:
                    "Package not found or access denied."

            });

        }


        const packageRow =
            packageRows[0];


        await query(
            `
            UPDATE mikrotik_packages
            SET
                package_name = ?,
                alias_name = ?,
                price = ?
            WHERE id = ?
            `,
            [

                String(
                    package_name
                ).trim(),

                String(
                    alias_name || ""
                ).trim(),

                Number(
                    price || 0
                ),

                packageRow.id

            ]
        );


        return res.json({

            status: true,

            success: true,

            message:
                "Package updated successfully."

        });

    } catch (error) {

        console.error(
            "Package update error:",
            error
        );


        return res.status(500).json({

            status: false,

            success: false,

            message:
                "Failed to update package."

        });

    }

}


/*
|--------------------------------------------------------------------------
| PACKAGE DELETE
|--------------------------------------------------------------------------
*/

async function packageDelete(
    req,
    res
) {

    try {

        const user =
            getAuthUser(req);


        const id =
            Number(
                req.params.id
            );


        if (
            !Number.isInteger(id) ||
            id <= 0
        ) {

            return res.status(400).json({

                status: false,

                success: false,

                message:
                    "Invalid package ID."

            });

        }


        if (
            ![
                "super_admin",
                "admin"
            ].includes(
                user.role
            )
        ) {

            return res.status(403).json({

                status: false,

                success: false,

                message:
                    "You do not have permission to delete packages."

            });

        }


        let sql = `
            DELETE FROM mikrotik_packages
            WHERE id = ?
        `;


        const params = [
            id
        ];


        if (
            !user.is_super_admin
        ) {

            sql += `
                AND company_id = ?
            `;

            params.push(
                user.company_id
            );

        }


        const result =
            await query(
                sql,
                params
            );


        if (
            !result.affectedRows
        ) {

            return res.status(404).json({

                status: false,

                success: false,

                message:
                    "Package not found or access denied."

            });

        }


        return res.json({

            status: true,

            success: true,

            message:
                "Package deleted successfully."

        });

    } catch (error) {

        console.error(
            "Package delete error:",
            error
        );


        return res.status(500).json({

            status: false,

            success: false,

            message:
                "Failed to delete package."

        });

    }

}


/*
|--------------------------------------------------------------------------
| CUSTOMER SYNC
|--------------------------------------------------------------------------
|
| MikroTik:
| /ppp/secret/print
|
|        ↓
|
| customers
|
| New customer:
| INSERT
|
| Existing customer:
| UPDATE
|
|--------------------------------------------------------------------------
*/

async function customerSync(
    req,
    res
) {

    let api = null;


    try {

        /*
        |--------------------------------------------------------------------------
        | ROUTER ID
        |--------------------------------------------------------------------------
        */

        const id =
            Number(
                req.params.id
            );


        if (
            !Number.isInteger(id) ||
            id <= 0
        ) {

            return res.status(400).json({

                status: false,

                success: false,

                message:
                    "Invalid router ID."

            });

        }


        /*
        |--------------------------------------------------------------------------
        | AUTH USER
        |--------------------------------------------------------------------------
        */

        const user =
            getAuthUser(req);


        /*
        |--------------------------------------------------------------------------
        | GET ROUTER
        |--------------------------------------------------------------------------
        */

        const router =
            await getRouter(
                req,
                id
            );


        if (!router) {

            return res.status(404).json({

                status: false,

                success: false,

                message:
                    "Router not found."

            });

        }


        /*
        |--------------------------------------------------------------------------
        | ROUTER COMPANY
        |--------------------------------------------------------------------------
        */

        const routerCompanyId =
            Number(
                router.company_id ||
                user.company_id ||
                0
            );


        if (
            routerCompanyId <= 0
        ) {

            return res.status(403).json({

                status: false,

                success: false,

                message:
                    "Router company is not configured."

            });

        }


        /*
        |--------------------------------------------------------------------------
        | MIKROTIK CONNECTION
        |--------------------------------------------------------------------------
        */

        api =
            new RouterOSAPI({

                host:
                    String(
                        router.ip
                    ),

                user:
                    String(
                        router.username
                    ),

                password:
                    String(
                        router.password
                    ),

                port:
                    Number(
                        router.port ||
                        8728
                    ),

                timeout:
                    Number(
                        router.timeout ||
                        10
                    ),

                tls:
                    Boolean(
                        Number(
                            router.use_ssl ||
                            0
                        )
                    )

            });


        await api.connect();


        /*
        |--------------------------------------------------------------------------
        | GET PPP SECRETS
        |--------------------------------------------------------------------------
        */

        // Request sensitive PPP secret fields (including passwords) from RouterOS.
        const secrets =
            await api.write([
                "/ppp/secret/print",
                "=show-sensitive=yes"
            ]);


        /*
        |--------------------------------------------------------------------------
        | CLOSE CONNECTION
        |--------------------------------------------------------------------------
        */

        try {

            await api.close();

        } catch (_) {}

        api = null;


        /*
        |--------------------------------------------------------------------------
        | VALIDATE RESPONSE
        |--------------------------------------------------------------------------
        */

        if (
            !Array.isArray(
                secrets
            )
        ) {

            return res.status(500).json({

                status: false,

                success: false,

                message:
                    "No PPP Customer Found."

            });

        }


        /*
        |--------------------------------------------------------------------------
        | SELECTED CUSTOMER FILTER
        |--------------------------------------------------------------------------
        */

        const requestedUsernames =
            Array.isArray(req.body?.usernames)
                ? [...new Set(
                    req.body.usernames
                        .map(username => String(username || "").trim())
                        .filter(Boolean)
                )]
                : null;

        if (
            req.path.endsWith("/sync-selected") &&
            (!requestedUsernames || !requestedUsernames.length)
        ) {
            return res.status(400).json({
                status: false,
                success: false,
                message: "Select at least one PPPoE customer."
            });
        }


        /*
        |--------------------------------------------------------------------------
        | READ CUSTOMERS TABLE
        |--------------------------------------------------------------------------
        */

        const columns =
            await query(
                `
                SHOW COLUMNS FROM customers
                `
            );


        const columnMap = {};


        for (
            const column of columns
        ) {

            if (
                column &&
                column.Field
            ) {

                columnMap[
                    column.Field
                ] = true;

            }

        }


        /*
        |--------------------------------------------------------------------------
        | REQUIRED COLUMNS
        |--------------------------------------------------------------------------
        */

        if (
            !columnMap.pppoe_username ||
            !columnMap.mikrotik_id
        ) {

            return res.status(500).json({

                status: false,

                success: false,

                message:
                    "customers table must contain pppoe_username and mikrotik_id."

            });

        }


        /*
        |--------------------------------------------------------------------------
        | COUNTERS
        |--------------------------------------------------------------------------
        */

        const includeInactive =
            [true, 1, "1", "true"].includes(
                req.body?.include_inactive
            );


        const syncSecrets =
            requestedUsernames
                ? secrets.filter(secret =>
                    requestedUsernames.includes(
                        String(secret?.name || "").trim()
                    )
                )
                : secrets;

        const total =
            syncSecrets.length;

        // Use Bangladesh local date for the billing cycle and promise date.
        const syncToday = new Intl.DateTimeFormat("en-CA", {
            timeZone: "Asia/Dhaka",
            year: "numeric",
            month: "2-digit",
            day: "2-digit"
        }).format(new Date());


        let inserted = 0;

        let updated = 0;

        let failed = 0;

        let skipped = 0;

        let inactive = 0;


        /*
        |--------------------------------------------------------------------------
        | LOOP PPP SECRET
        |--------------------------------------------------------------------------
        */

        for (
            const secret of syncSecrets
        ) {

            try {

                /*
                |--------------------------------------------------------------------------
                | USERNAME
                |--------------------------------------------------------------------------
                */

                const username =
                    String(
                        secret?.name ||
                        ""
                    ).trim();


                if (
                    !username
                ) {

                    skipped++;

                    continue;

                }


                /*
                |--------------------------------------------------------------------------
                | PASSWORD
                |--------------------------------------------------------------------------
                */

                const password =
                    String(
                        secret?.password ||
                        ""
                    );


                /*
                |--------------------------------------------------------------------------
                | PROFILE
                |--------------------------------------------------------------------------
                */

                const profile =
                    String(
                        secret?.profile ||
                        ""
                    ).trim();


                /*
                |--------------------------------------------------------------------------
                | DISABLED
                |--------------------------------------------------------------------------
                */

                const disabled =
                    String(
                        secret?.disabled ??
                        "false"
                    )
                    .trim()
                    .toLowerCase();


                const isInactive =
                    [
                        "true",
                        "yes",
                        "1"
                    ].includes(
                        disabled
                    );


                if (
                    isInactive
                ) {

                    inactive++;

                }


                if (
                    isInactive &&
                    !includeInactive
                ) {

                    skipped++;

                    continue;

                }


                /*
                |--------------------------------------------------------------------------
                | FIND PACKAGE
                |--------------------------------------------------------------------------
                */

                let packageId = 0;


                if (
                    profile
                ) {

                    const packageRows =
                        await query(
                            `
                            SELECT
                                id
                            FROM mikrotik_packages
                            WHERE router_id = ?
                            AND company_id = ?
                            AND package_name = ?
                            LIMIT 1
                            `,
                            [

                                id,

                                routerCompanyId,

                                profile

                            ]
                        );


                    if (
                        packageRows.length
                    ) {

                        packageId =
                            Number(
                                packageRows[0].id ||
                                0
                            );

                    }

                }


                /*
                |--------------------------------------------------------------------------
                | FIND EXISTING CUSTOMER
                |--------------------------------------------------------------------------
                */

                let existingSql = `
                    SELECT
                        id,
                        customer_id,
                        billing_cycle,
                        promise_date
                    FROM customers
                    WHERE pppoe_username = ?
                `;


                const existingParams = [

                    username

                ];


                /*
                |--------------------------------------------------------------------------
                | COMPANY SCOPE
                |--------------------------------------------------------------------------
                */

                if (
                    columnMap.company_id
                ) {

                    existingSql += `
                        AND company_id = ?
                    `;

                    existingParams.push(
                        routerCompanyId
                    );

                }


                existingSql += `
                    LIMIT 1
                `;


                const existingRows =
                    await query(
                        existingSql,
                        existingParams
                    );


                /*
                |--------------------------------------------------------------------------
                | UPDATE EXISTING CUSTOMER
                |--------------------------------------------------------------------------
                */

                if (
                    existingRows.length
                ) {

                    const customerId =
                        Number(
                            existingRows[0].id
                        );


                    const fields = [];

                    const values = [];


                    /*
                    |------------------------------------------------------------------
                    | PASSWORD
                    |------------------------------------------------------------------
                    */

                    // Keep the PPPoE password in its actual customer column.
                    if (
                        columnMap.pppoe_password &&
                        password !== ""
                    ) {

                        fields.push(
                            "pppoe_password = ?"
                        );

                        values.push(
                            password
                        );

                    }

                    // Import MikroTik comments into the customer comments field.
                    if (
                        columnMap.comments &&
                        secret?.comment !== undefined
                    ) {

                        fields.push(
                            "comments = ?"
                        );

                        values.push(
                            String(secret.comment || "")
                        );

                    }

                    // Backfill a missing customer ID using the stable internal row ID.
                    if (
                        columnMap.customer_id &&
                        !String(existingRows[0].customer_id || "").trim()
                    ) {

                        fields.push(
                            "customer_id = ?"
                        );

                        values.push(
                            String(customerId)
                        );

                    }

                    // Fill dates only when they are missing; preserve existing billing settings.
                    if (
                        columnMap.billing_cycle &&
                        !existingRows[0].billing_cycle
                    ) {

                        fields.push("billing_cycle = ?");

                        values.push(syncToday);

                    }

                    if (
                        columnMap.promise_date &&
                        !existingRows[0].promise_date
                    ) {

                        fields.push("promise_date = ?");

                        values.push(syncToday);

                    }


                    /*
                    |------------------------------------------------------------------
                    | PACKAGE ID
                    |------------------------------------------------------------------
                    */

                    if (
                        columnMap.package_id
                    ) {

                        fields.push(
                            "package_id = ?"
                        );

                        values.push(
                            packageId
                        );

                    }


                    /*
                    |------------------------------------------------------------------
                    | PACKAGE
                    |------------------------------------------------------------------
                    */

                    if (
                        columnMap.package
                    ) {

                        fields.push(
                            "`package` = ?"
                        );

                        values.push(
                            profile
                        );

                    }


                    /*
                    |------------------------------------------------------------------
                    | PROFILE
                    |------------------------------------------------------------------
                    */

                    if (
                        columnMap.profile
                    ) {

                        fields.push(
                            "profile = ?"
                        );

                        values.push(
                            profile
                        );

                    }


                    /*
                    |------------------------------------------------------------------
                    | STATUS
                    |------------------------------------------------------------------
                    */

                    if (
                        columnMap.status
                    ) {

                        fields.push(
                            "status = ?"
                        );

                        values.push(
                            isInactive
                                ? "inactive"
                                : "active"
                        );

                    }


                    /*
                    |------------------------------------------------------------------
                    | COMPANY ID
                    |------------------------------------------------------------------
                    */

                    if (
                        columnMap.company_id
                    ) {

                        fields.push(
                            "company_id = ?"
                        );

                        values.push(
                            routerCompanyId
                        );

                    }


                    /*
                    |------------------------------------------------------------------
                    | UPDATED AT
                    |------------------------------------------------------------------
                    */

                    if (
                        columnMap.updated_at
                    ) {

                        fields.push(
                            "updated_at = NOW()"
                        );

                    }


                    /*
                    |------------------------------------------------------------------
                    | UPDATE
                    |------------------------------------------------------------------
                    */

                    if (
                        fields.length
                    ) {

                        values.push(
                            customerId
                        );


                        let updateSql = `
                            UPDATE customers
                            SET
                                ${fields.join(", ")}
                            WHERE id = ?
                        `;


                        if (
                            columnMap.company_id
                        ) {

                            updateSql += `
                                AND company_id = ?
                            `;

                            values.push(
                                routerCompanyId
                            );

                        }


                        updateSql += `
                            LIMIT 1
                        `;


                        await query(
                            updateSql,
                            values
                        );

                    }


                    updated++;

                    continue;

                }


                /*
                |--------------------------------------------------------------------------
                | INSERT NEW CUSTOMER
                |--------------------------------------------------------------------------
                */

                const insertColumns = [

                    "pppoe_username"

                ];


                const insertValues = [

                    username

                ];

                // Use a temporary unique value; replace it with the generated DB ID after INSERT.
                if (columnMap.customer_id) {

                    insertColumns.push("customer_id");

                    insertValues.push(
                        `SYNC-${id}-${Date.now()}-${inserted}`.slice(0, 50)
                    );

                }


                /*
                |------------------------------------------------------------------
                | PASSWORD
                |------------------------------------------------------------------
                */

                if (
                    columnMap.pppoe_password
                ) {

                    insertColumns.push(
                        "pppoe_password"
                    );

                    insertValues.push(
                        password
                    );

                }

                if (
                    columnMap.comments
                ) {

                    insertColumns.push(
                        "comments"
                    );

                    insertValues.push(
                        String(secret?.comment || "")
                    );

                }

                // Start the billing cycle today; promise date defaults to the same day.
                if (columnMap.billing_cycle) {

                    insertColumns.push("billing_cycle");

                    insertValues.push(syncToday);

                }

                if (columnMap.promise_date) {

                    insertColumns.push("promise_date");

                    insertValues.push(syncToday);

                }


                /*
                |------------------------------------------------------------------
                | MIKROTIK ID
                |------------------------------------------------------------------
                */

                insertColumns.push(
                    "mikrotik_id"
                );

                insertValues.push(
                    id
                );


                /*
                |------------------------------------------------------------------
                | COMPANY ID
                |------------------------------------------------------------------
                */

                if (
                    columnMap.company_id
                ) {

                    insertColumns.push(
                        "company_id"
                    );

                    insertValues.push(
                        routerCompanyId
                    );

                }


                /*
                |------------------------------------------------------------------
                | PACKAGE ID
                |------------------------------------------------------------------
                */

                if (
                    columnMap.package_id
                ) {

                    insertColumns.push(
                        "package_id"
                    );

                    insertValues.push(
                        packageId
                    );

                }


                /*
                |------------------------------------------------------------------
                | PACKAGE
                |------------------------------------------------------------------
                */

                if (
                    columnMap.package
                ) {

                    insertColumns.push(
                        "`package`"
                    );

                    insertValues.push(
                        profile
                    );

                }


                /*
                |------------------------------------------------------------------
                | PROFILE
                |------------------------------------------------------------------
                */

                if (
                    columnMap.profile
                ) {

                    insertColumns.push(
                        "profile"
                    );

                    insertValues.push(
                        profile
                    );

                }


                /*
                |------------------------------------------------------------------
                | STATUS
                |------------------------------------------------------------------
                */

                if (
                    columnMap.status
                ) {

                    insertColumns.push(
                        "status"
                    );

                    insertValues.push(
                        isInactive
                            ? "inactive"
                            : "active"
                    );

                }


                /*
                |------------------------------------------------------------------
                | CREATED BY
                |------------------------------------------------------------------
                */

                if (
                    columnMap.created_by
                ) {

                    insertColumns.push(
                        "created_by"
                    );

                    insertValues.push(
                        user.id
                    );

                }


                /*
                |------------------------------------------------------------------
                | CREATED AT
                |------------------------------------------------------------------
                */

                if (
                    columnMap.created_at
                ) {

                    insertColumns.push(
                        "created_at"
                    );

                    insertValues.push(
                        new Date()
                    );

                }


                /*
                |------------------------------------------------------------------
                | INSERT QUERY
                |------------------------------------------------------------------
                */

                const placeholders =
                    insertColumns
                        .map(
                            () => "?"
                        )
                        .join(", ");


                const [insertResult] =
                    await db.execute(
                        `
                        INSERT INTO customers
                        (
                            ${insertColumns.join(", ")}
                        )
                        VALUES
                        (
                            ${placeholders}
                        )
                        `,
                        insertValues
                    );

                // Customer ID defaults to the generated internal row ID and remains editable later.
                if (
                    columnMap.customer_id &&
                    Number(insertResult.insertId) > 0
                ) {

                    await query(
                        `
                        UPDATE customers
                        SET customer_id = ?
                        WHERE id = ?
                        ${columnMap.company_id ? "AND company_id = ?" : ""}
                        LIMIT 1
                        `,
                        columnMap.company_id
                            ? [
                                String(insertResult.insertId),
                                insertResult.insertId,
                                routerCompanyId
                            ]
                            : [
                                String(insertResult.insertId),
                                insertResult.insertId
                            ]
                    );

                }


                inserted++;

            } catch (customerError) {

                console.error(
                    "Customer sync item error:",
                    customerError
                );


                failed++;

            }

        }


        /*
        |--------------------------------------------------------------------------
        | FINAL RESPONSE
        |--------------------------------------------------------------------------
        */

        return res.json({

            status: true,

            success: true,

            message:
                "Customer Sync Completed",

            router:
                router.name || "",

            total_customer:
                total,

            inserted,

            updated,

            failed,

            skipped,

            inactive,

            time:
                new Date().toISOString()

        });

    } catch (error) {

        /*
        |--------------------------------------------------------------------------
        | CLOSE MIKROTIK ON ERROR
        |--------------------------------------------------------------------------
        */

        if (api) {

            try {

                await api.close();

            } catch (_) {}

        }


        console.error(
            "Customer sync error:",
            error
        );


        return res.status(500).json({

            status: false,

            success: false,

            message:
                error.message ||
                "Customer sync failed."

        });

    }

}


/*
|--------------------------------------------------------------------------
| ACTIVE CUSTOMERS
|--------------------------------------------------------------------------
*/

async function activeCustomers(
    req,
    res
) {

    try {

        const id =
            Number(
                req.params.id
            );


        const router =
            await getRouter(
                req,
                id
            );


        if (!router) {

            return res.status(404).json({

                status: false,

                success: false,

                message:
                    "Router not found."

            });

        }


        const active =
            await mt.active(
                router
            );


        return res.json({

            status: true,

            success: true,

            customers:
                active

        });

    } catch (error) {

        console.error(
            "Active customers error:",
            error
        );


        return res.status(500).json({

            status: false,

            success: false,

            message:
                error.message ||
                "Failed to load active customers."

        });

    }

}


/*
|--------------------------------------------------------------------------
| EXPORT
|--------------------------------------------------------------------------
*/

module.exports = {

    list,

    create,

    update,

    remove,

    check,

    dashboardStatus,

    history,

    packages,

    packageSync,

    packageUpdate,

    packageDelete,

    customerSync,

    activeCustomers

};