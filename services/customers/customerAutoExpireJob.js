"use strict";

/*
| Tenant-isolated scheduler:
| - each ISP has its own advisory lock
| - Month Start runs before that ISP's Auto Expire
| - one ISP failure never prevents the next ISP from running
| - Auto Expire enforces company_id in every customer query/update
*/

const db = require("../../config/database");
const expireService = require("./customer-auto-expire.service");
const monthStart = require("./customer-month-start.service");

const EVERY_MS = 10 * 60 * 1000;
const TENANT_CONCURRENCY = 3;

let started = false;
let running = false;

async function runCompany(companyId, dependencies = {}) {
    const database = dependencies.db || db;
    const expire = dependencies.expireService || expireService;
    const start = dependencies.monthStart || monthStart;
    const logger = dependencies.logger || console;
    const cid = Number(companyId);
    if (!Number.isSafeInteger(cid) || cid <= 0) return;

    const conn = await database.getConnection();
    const lockName = `netfee_auto_expire_${cid}`;
    let acquired = false;

    try {
        const [[lock]] = await conn.query("SELECT GET_LOCK(?, 0) AS ok", [lockName]);
        acquired = Number(lock.ok) === 1;
        if (!acquired) return;

        let monthResult;
        try {
            monthResult = await start.run({
                companyId: cid,
                log: msg => logger.log(`[monthStart][company:${cid}]`, msg)
            });
        } catch (e) {
            logger.error(`[monthStart][company:${cid}] error:`, e.message);
            // Never expire customers using a stale monthly billing baseline.
            return;
        }

        if (monthResult?.skipped && monthResult.reason !== "already ran this month") {
            logger.log(`[autoExpire][company:${cid}] skipped: Month Start did not complete.`);
            return;
        }

        await expire.run({
            companyId: cid,
            log: msg => {
                if (msg !== "Nothing to expire.") {
                    logger.log(`[autoExpire][company:${cid}]`, msg);
                }
            }
        });
    } catch (e) {
        logger.error(`[autoExpire][company:${cid}] error:`, e.message);
    } finally {
        if (acquired) {
            try { await conn.query("SELECT RELEASE_LOCK(?)", [lockName]); }
            catch (e) { logger.error(`[autoExpire][company:${cid}] lock release error:`, e.message); }
        }
        conn.release();
    }
}

async function runBounded(items, limit, worker) {
    let next = 0;
    const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
        while (next < items.length) {
            const item = items[next++];
            await worker(item);
        }
    });
    await Promise.all(workers);
}

async function tick() {
    if (running) return;
    running = true;

    try {
        const [companies] = await db.query(
            "SELECT DISTINCT company_id FROM customers WHERE company_id IS NOT NULL AND company_id > 0 ORDER BY company_id ASC"
        );

        const ids = companies.map(row => Number(row.company_id)).filter(id => Number.isSafeInteger(id) && id > 0);
        await runBounded(ids, TENANT_CONCURRENCY, runCompany);
    } catch (e) {
        console.error("[autoExpire] scheduler error:", e.message);
    } finally {
        running = false;
    }
}

function start() {
    if (started) return;
    started = true;

    setTimeout(tick, 30 * 1000).unref();
    setInterval(tick, EVERY_MS).unref();
}

module.exports = { start, tick, runCompany, _test: { runBounded } };
