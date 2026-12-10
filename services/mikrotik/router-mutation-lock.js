"use strict";

const crypto = require("crypto");
const db = require("../../config/database");

function normalizeEndpoint({ host, port }) {
    const normalizedHost = String(host || "").trim().toLowerCase();
    const numericPort = Number(port);
    const normalizedPort = Number.isInteger(numericPort) && numericPort > 0
        ? numericPort
        : 8728;

    if (!normalizedHost) {
        throw new Error("MikroTik endpoint is invalid.");
    }

    return {
        host: normalizedHost,
        port: normalizedPort,
        lockName: "ppp_mut_" + crypto
            .createHash("sha256")
            .update(normalizedHost + ":" + normalizedPort)
            .digest("hex")
            .slice(0, 48)
    };
}

function createRouterMutationLock({ db: database }) {
    if (!database || typeof database.getConnection !== "function") {
        throw new TypeError("A MySQL-compatible database pool is required.");
    }

    async function withEndpointMutationLock(endpoint, work) {
        if (typeof work !== "function") {
            throw new TypeError("A mutation callback is required.");
        }

        const normalized = normalizeEndpoint(endpoint || {});
        const conn = await database.getConnection();
        let acquired = false;

        try {
            const [[row]] = await conn.query(
                "SELECT GET_LOCK(?, 30) AS ok",
                [normalized.lockName]
            );
            acquired = Number(row && row.ok) === 1;

            if (!acquired) {
                throw new Error("MikroTik is busy with another PPP operation. Please retry.");
            }

            return await work(normalized);
        } finally {
            if (acquired) {
                try {
                    await conn.query("SELECT RELEASE_LOCK(?)", [normalized.lockName]);
                } catch (_) {
                    // Closing the connection also releases MySQL advisory locks.
                }
            }
            conn.release();
        }
    }

    async function withRouterMutationLock(routerId, work) {
        const rid = Number(routerId);
        if (!Number.isSafeInteger(rid) || rid <= 0) {
            throw new Error("A valid MikroTik router is required for PPP mutation.");
        }

        const [rows] = await database.query(
            "SELECT ip, port FROM mikrotik_servers WHERE id = ? LIMIT 1",
            [rid]
        );
        const router = rows && rows[0];

        if (!router) {
            throw new Error("MikroTik server not found.");
        }

        return withEndpointMutationLock({ host: router.ip, port: router.port }, work);
    }

    return { withEndpointMutationLock, withRouterMutationLock };
}

const locks = createRouterMutationLock({ db });

module.exports = {
    normalizeEndpoint,
    createRouterMutationLock,
    withEndpointMutationLock: locks.withEndpointMutationLock,
    withRouterMutationLock: locks.withRouterMutationLock
};
