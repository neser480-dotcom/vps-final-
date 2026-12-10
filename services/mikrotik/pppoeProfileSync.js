"use strict";

const { RouterOSAPI } = require("./routeros-client");
const { withEndpointMutationLock } = require("./router-mutation-lock");

/**
 * Synchronizes a PPPoE secret profile and refreshes an active session.
 * The shared endpoint lock coordinates this path with all other PPP mutations.
 */
async function syncPppoeProfile(routerCfg, pppoeUser, newProfile) {
    if (!routerCfg || !routerCfg.host || !pppoeUser || !newProfile) {
        return { synced: false, reason: "MISSING_ROUTER_OR_USER" };
    }

    try {
        return await withEndpointMutationLock({
            host: routerCfg.host,
            port: routerCfg.port
        }, async endpoint => {
            const client = new RouterOSAPI({
                host: endpoint.host,
                port: endpoint.port,
                user: routerCfg.username,
                password: routerCfg.password,
                timeout: 8
            });

            try {
                await client.connect();

                const secrets = await client.write("/ppp/secret/print", [
                    `?name=${pppoeUser}`
                ]);

                if (!Array.isArray(secrets) || secrets.length === 0) {
                    return { synced: false, reason: "SECRET_NOT_FOUND" };
                }

                const secretId = secrets[0][".id"];
                if (!secretId) {
                    return { synced: false, reason: "SECRET_ID_NOT_FOUND" };
                }

                await client.write("/ppp/secret/set", [
                    `=.id=${secretId}`,
                    `=profile=${newProfile}`
                ]);

                // Disconnect only this customer's active session so the new profile applies.
                const activeSessions = await client.write("/ppp/active/print", [
                    `?name=${pppoeUser}`
                ]);

                for (const session of Array.isArray(activeSessions) ? activeSessions : []) {
                    if (session[".id"]) {
                        await client.write("/ppp/active/remove", [
                            `=.id=${session[".id"]}`
                        ]);
                    }
                }

                return { synced: true };
            } finally {
                try { await client.close(); } catch (_) {}
            }
        });
    } catch (err) {
        return { synced: false, reason: err.message || "MIKROTIK_ERROR" };
    }
}

module.exports = { syncPppoeProfile };
