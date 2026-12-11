"use strict";

/*
|--------------------------------------------------------------------------
| CUSTOMER AUTO EXPIRE
|--------------------------------------------------------------------------
| Port of customers/cron/auto_expire.php  (bulk/auto_expire.php is identical)
|
| 1) EXPIRE: Active customers whose promise date has passed (or, with no
|    promise date, whose billing cycle has passed) are moved to the MikroTik
|    block profile and set to status 'Expired'.
| 2) OPTIONAL (AUTO_REACTIVATE): Expired customers whose date moved to the
|    future become Active again.
|
| Date-only values (00:00:00) count as valid for the whole day.
|--------------------------------------------------------------------------
*/

const db = require("../../config/database");
const ppp = require("../ppp.service");

const SETTINGS = {
    AUTO_REACTIVATE: false,  /* true = Expired customer with a future date becomes Active again */
    MAX_PER_RUN: 300,        /* customers handled per run */
    TIMEZONE: "Asia/Dhaka"
};


function nowInZone(timeZone) {

    /* "sv-SE" prints "YYYY-MM-DD HH:mm:ss" */
    const stamp = new Intl.DateTimeFormat("sv-SE", {
        timeZone,
        year: "numeric", month: "2-digit", day: "2-digit",
        hour: "2-digit", minute: "2-digit", second: "2-digit",
        hour12: false
    }).format(new Date());

    return { now: stamp, today: stamp.slice(0, 10) };
}

function expiredExpr(col, now, today) {
    return `(\`${col}\` > '1000-01-01' AND ((\`${col}\` <= '${now}' AND TIME(\`${col}\`) <> '00:00:00') OR DATE(\`${col}\`) < '${today}'))`;
}

function emptyExpr(col) {
    return `(\`${col}\` IS NULL OR \`${col}\` <= '1000-01-01')`;
}

/*
 * A manually extended promise_date is temporary. When wallet renewal occurs,
 * the next promise date must follow the next billing-cycle date.
 */
function monthlyRenewalPromiseSql(promiseCol, billingCol) {
    const promise = `\`${promiseCol}\``;
    const billing = billingCol ? `\`${billingCol}\`` : null;
    return `CASE
        ${billing ? `WHEN ${billing} IS NOT NULL AND ${billing} > '1000-01-01' THEN DATE_ADD(${billing}, INTERVAL 1 MONTH)` : ""}
        WHEN ${promise} IS NOT NULL AND ${promise} > '1000-01-01'
        THEN DATE_ADD(${promise}, INTERVAL 1 MONTH)
        ELSE ${promise} END`;
}

async function firstColumn(table, candidates) {

    const [cols] = await db.query("SHOW COLUMNS FROM ??", [table]);

    const have = new Set(cols.map(c => c.Field));

    return candidates.find(c => have.has(c)) || null;
}

async function selectCursorBatch(companyId, action, baseSql, params, limit) {
    await db.query(
        "INSERT IGNORE INTO customer_auto_expire_cursors (company_id, action, last_customer_id) VALUES (?, ?, 0)",
        [companyId, action]
    );
    const [[cursor]] = await db.query(
        "SELECT last_customer_id FROM customer_auto_expire_cursors WHERE company_id = ? AND action = ?",
        [companyId, action]
    );
    const lastId = Number(cursor?.last_customer_id || 0);

    let [rows] = await db.query(
        `${baseSql} AND id > ? ORDER BY id ASC LIMIT ?`,
        [...params, lastId, limit]
    );
    if (!rows.length && lastId > 0) {
        [rows] = await db.query(
            `${baseSql} ORDER BY id ASC LIMIT ?`,
            [...params, limit]
        );
    }
    return rows;
}

function cursorCheckpoint(rows, failedIds = []) {
    if (!rows.length) return null;
    const failed = failedIds.map(Number).filter(id => Number.isSafeInteger(id) && id > 0);
    return failed.length ? Math.min(...failed) - 1 : Number(rows[rows.length - 1].id);
}

async function advanceCursor(companyId, action, rows, failedIds = []) {
    const checkpoint = cursorCheckpoint(rows, failedIds);
    if (checkpoint === null) return;
    await db.query(
        "UPDATE customer_auto_expire_cursors SET last_customer_id = ?, updated_at = NOW() WHERE company_id = ? AND action = ?",
        [checkpoint, companyId, action]
    );
}

async function activity(c, action, text) {

    try {
        await db.query(
            `INSERT INTO activity_logs
                (user_id, company_id, customer_id, action, description, module, created_at)
             VALUES (0, ?, ?, ?, ?, 'customers', NOW())`,
            [Number(c.company_id), Number(c.id), action, String(text).slice(0, 500)]
        );
    } catch (_) {}
}


/*
|--------------------------------------------------------------------------
| RUN
|--------------------------------------------------------------------------
| `log(message)` receives every line. Returns the counters.
|--------------------------------------------------------------------------
*/

async function run({ companyId, log = console.log, settings = {} } = {}) {

    const cid = Number(companyId);
    if (!Number.isSafeInteger(cid) || cid <= 0) throw new Error("A valid companyId is required for Auto Expire");

    const cfg = { ...SETTINGS, ...settings };

    const { now, today } = nowInZone(cfg.TIMEZONE);

    const promiseCol = await firstColumn("customers", ["promise_date"]);
    const billingCol = await firstColumn("customers", ["billing_cycle"]);
    const autoCol = await firstColumn("customers", [
        "auto_connection", "automatic_connection", "connection_enabled",
        "auto_connect", "connection_on"
    ]);
    const userCol = await firstColumn("customers", [
        "pppoe_username", "username", "user_name", "login"
    ]);
    const deletedCol = await firstColumn("customers", ["deleted_at"]);
    const payCol = await firstColumn("customers", ["payment_status"]);

    if (!promiseCol || !userCol) {
        log("STOP: promise_date or PPPoE username column not found in customers table.");
        return null;
    }

    const promiseExpired = expiredExpr(promiseCol, now, today);

    let expired = promiseExpired;

    if (billingCol) {
        expired = `(${promiseExpired} OR (${emptyExpr(promiseCol)} AND ${expiredExpr(billingCol, now, today)}))`;
    }

    const hasPromise = `(\`${promiseCol}\` > '1000-01-01')`;

    const common =
        (deletedCol ? `\`${deletedCol}\` IS NULL AND ` : "") +
        (autoCol ? `COALESCE(\`${autoCol}\`, 1) = 1 AND ` : "");

    /* A customer who is already 'paid' for this month (recharged, or renewed from
       balance) and whose balance is not negative is NOT expired - even when
       promise_date has passed and the balance is 0. The month-start job sets
       payment_status back to 'unpaid' on the 1st, so the next month is checked again.
       Customers whose balance still covers a full bill are NOT exempted here:
       they stay in the list so the renewal below deducts the bill and moves
       promise_date forward (otherwise their balance would never be used). */
    const keepActive = payCol
        ? `AND NOT (LOWER(\`${payCol}\`) = 'paid'
                    AND COALESCE(balance, 0) >= 0
                    AND NOT (COALESCE(monthly_bill, 0) > 0 AND COALESCE(balance, 0) >= COALESCE(monthly_bill, 0)))`
        : "";

    /* Day Left is calculated from billing_cycle. While billing_cycle has not
       passed (Day Left today or in the future) the customer is still covered,
       even if an old promise_date has passed - so nothing is expired or
       deducted for them. Once billing_cycle passes, the normal rules apply. */
    const billingCovered = billingCol
        ? `AND NOT (\`${billingCol}\` > '1000-01-01' AND NOT ${expiredExpr(billingCol, now, today)})`
        : "";

    const counts = { expired: 0, renewed: 0, reactivated: 0, skipped: 0, failed: 0 };

    /* customers belong to many companies - one super session serves all routers */
    const session = ppp.createSession({ companyId: cid });

    try {

        /* ---------- 1) EXPIRE ---------- */
        const toExpire = await selectCursorBatch(
            cid,
            "expire",
            `SELECT id, company_id, name, mikrotik_id, monthly_bill, balance,
                    \`${userCol}\` AS pppoe, \`${promiseCol}\` AS promise
             FROM customers
             WHERE company_id = ? AND ${common} LOWER(status) = 'active' AND ${expired} ${billingCovered} ${keepActive}`,
            [cid],
            cfg.MAX_PER_RUN
        );

        const failedExpireIds = [];

        for (const c of toExpire) {

            const cid = Number(c.id);
            const pppoe = String(c.pppoe || "").trim();
            const label = `#${cid} ${c.name} (${pppoe})`;

            try {

                /*
                 * Promise / billing date has passed:
                 *   balance covers the monthly bill -> take it from balance,
                 *   move billing cycle one month, customer stays Active.
                 *   no balance                      -> expire (below).
                 */
                if (payCol && Number(c.monthly_bill) > 0 && Number(c.balance) >= Number(c.monthly_bill)) {

                    /* Advance promise_date first, while billing_cycle still has its old value.
                       This also handles customers whose promise_date is empty. */
                    const promiseSet = promiseCol
                        ? `\`${promiseCol}\` = ${monthlyRenewalPromiseSql(promiseCol, billingCol)}`
                        : "";
                    const cycleSet = billingCol
                        ? `, \`${billingCol}\` = CASE WHEN \`${billingCol}\` > '1000-01-01'
                                 THEN DATE_ADD(\`${billingCol}\`, INTERVAL 1 MONTH)
                                 ELSE \`${billingCol}\` END`
                        : "";

                    const [renew] = await db.query(
                        `UPDATE customers
                         SET ${promiseSet},
                             balance = balance - monthly_bill,
                             \`${payCol}\` = 'paid'${cycleSet}
                         WHERE id = ? AND company_id = ? AND LOWER(status) = 'active'
                           AND ${common} monthly_bill > 0 AND balance >= monthly_bill
                           AND ${expired} ${billingCovered} ${keepActive}
                         LIMIT 1`,
                        [cid, companyId]
                    );

                    if (renew.affectedRows) {

                        await activity(
                            c, "auto_balance_deduct",
                            `Auto renewed from balance: ${c.name} | Bill: ${c.monthly_bill} | Balance was: ${c.balance}`
                        );

                        counts.renewed++;
                        log(`RENEWED ${label} (bill ${c.monthly_bill} taken from balance ${c.balance})`);
                        continue;
                    }

                    counts.skipped++;
                    log(`SKIP ${label}: renewal update affected 0 rows; retry next run.`);
                    continue;
                }

                /*
                 * Serialize against Recharge by holding the customer row lock
                 * from the final eligibility check through the MikroTik block
                 * and the status update. Recharge uses SELECT ... FOR UPDATE
                 * on the same row, so a successful payment cannot be overwritten
                 * by a stale expire decision.
                 */
                const lockConn = await db.getConnection();
                try {
                    await lockConn.beginTransaction();
                    const [latestRows] = await lockConn.query(
                        `SELECT id, balance, monthly_bill, payment_status, mikrotik_id
                         FROM customers
                         WHERE id = ? AND company_id = ?
                           AND ${common} LOWER(status) = 'active'
                           AND ${expired} ${billingCovered} ${keepActive}
                         LIMIT 1 FOR UPDATE`,
                        [cid, companyId]
                    );

                    if (!latestRows.length) {
                        await lockConn.rollback();
                        counts.skipped++;
                        log(`SKIP ${label}: customer is no longer eligible for expiration.`);
                        continue;
                    }

                    const latest = latestRows[0];
                    if (Number(latest.monthly_bill) > 0 &&
                        Number(latest.balance) >= Number(latest.monthly_bill)) {
                        await lockConn.rollback();
                        counts.skipped++;
                        log(`SKIP ${label}: current balance covers the bill; renewal will retry next run.`);
                        continue;
                    }

                    if (!pppoe) {
                        await lockConn.rollback();
                        counts.skipped++;
                        log(`SKIP  ${label}: PPPoE username is missing.`);
                        continue;
                    }

                    const routerId = await ppp.resolveRouter(session, {
                        customerId: cid,
                        mikrotikId: Number(latest.mikrotik_id || c.mikrotik_id || 0),
                        pppoe,
                        persist: false
                    });

                    if (routerId <= 0) {
                        await lockConn.rollback();
                        counts.skipped++;
                        log(`SKIP  ${label}: no MikroTik router linked.`);
                        continue;
                    }

                    if (!Number(latest.mikrotik_id || 0)) {
                        await lockConn.query(
                            "UPDATE customers SET mikrotik_id = ? WHERE id = ? AND company_id = ? AND (mikrotik_id IS NULL OR mikrotik_id = 0)",
                            [routerId, cid, companyId]
                        );
                    }

                    const api = await session.api(routerId);
                    await ppp.blockCustomer(api, {
                        pppoe,
                        blockProfileName: await ppp.blockProfile(routerId),
                        customerId: cid
                    });

                    const [statusUpdate] = await lockConn.query(
                        `UPDATE customers SET status = 'Expired'
                         WHERE id = ? AND company_id = ? AND LOWER(status) = 'active'
                           AND ${common} ${expired} ${billingCovered} ${keepActive}
                         LIMIT 1`,
                        [cid, companyId]
                    );
                    if (Number(statusUpdate.affectedRows) !== 1) {
                        throw new Error("Customer state changed before expiration could be committed.");
                    }

                    await lockConn.commit();
                } catch (e) {
                    try { await lockConn.rollback(); } catch (_) {}
                    throw e;
                } finally {
                    lockConn.release();
                }

                await activity(c, "auto_expire", `Auto expired: ${c.name} | Date: ${c.promise}`);

                counts.expired++;
                log(`EXPIRED ${label} (date ${c.promise})`);

            } catch (e) {
                counts.failed++;
                failedExpireIds.push(cid);
                log(`FAIL  ${label}: ${e.message} - retained for retry on the next scheduler pass.`);
            }
        }

        await advanceCursor(cid, "expire", toExpire, failedExpireIds);

        /* ---------- 2) OPTIONAL: reactivate ---------- */
        if (cfg.AUTO_REACTIVATE) {

            const toActivate = await selectCursorBatch(
                cid,
                "reactivate",
                `SELECT id, company_id, name, mikrotik_id, \`${userCol}\` AS pppoe, \`${promiseCol}\` AS promise
                 FROM customers
                 WHERE company_id = ? AND ${common} LOWER(status) = 'expired' AND ${hasPromise} AND NOT ${promiseExpired}`,
                [cid],
                cfg.MAX_PER_RUN
            );

            const failedReactivateIds = [];

            for (const c of toActivate) {

                const cid = Number(c.id);
                const pppoe = String(c.pppoe || "").trim();
                const label = `#${cid} ${c.name} (${pppoe})`;

                try {

                    if (!pppoe) continue;

                    const lockConn = await db.getConnection();
                    try {
                        await lockConn.beginTransaction();
                        const [latestRows] = await lockConn.query(
                            `SELECT id, mikrotik_id
                             FROM customers
                             WHERE id = ? AND company_id = ? AND ${common}
                               LOWER(status) = 'expired' AND ${hasPromise} AND NOT ${promiseExpired}
                             LIMIT 1 FOR UPDATE`,
                            [cid, companyId]
                        );
                        if (!latestRows.length) {
                            await lockConn.rollback();
                            counts.skipped++;
                            continue;
                        }

                        const routerId = await ppp.resolveRouter(session, {
                            customerId: cid,
                            mikrotikId: Number(latestRows[0].mikrotik_id || c.mikrotik_id || 0),
                            pppoe,
                            persist: false
                        });
                        if (routerId <= 0) {
                            await lockConn.rollback();
                            counts.skipped++;
                            continue;
                        }

                        if (!Number(latestRows[0].mikrotik_id || 0)) {
                            await lockConn.query(
                                "UPDATE customers SET mikrotik_id = ? WHERE id = ? AND company_id = ? AND (mikrotik_id IS NULL OR mikrotik_id = 0)",
                                [routerId, cid, companyId]
                            );
                        }

                        const api = await session.api(routerId);
                        await ppp.unblockCustomer(api, { pppoe, routerId, customerId: cid });

                        const [activated] = await lockConn.query(
                            `UPDATE customers SET status = 'Active'
                             WHERE id = ? AND company_id = ? AND ${common}
                               LOWER(status) = 'expired' AND ${hasPromise} AND NOT ${promiseExpired}
                             LIMIT 1`,
                            [cid, companyId]
                        );
                        if (Number(activated.affectedRows) !== 1) {
                            throw new Error("Customer state changed before reactivation could be committed.");
                        }
                        await lockConn.commit();
                    } catch (e) {
                        try { await lockConn.rollback(); } catch (_) {}
                        throw e;
                    } finally {
                        lockConn.release();
                    }

                    await activity(c, "auto_reactivate", `Auto reactivated: ${c.name} | Date: ${c.promise}`);

                    counts.reactivated++;
                    log(`ACTIVE ${label} (date ${c.promise})`);

                } catch (e) {
                    counts.failed++;
                    failedReactivateIds.push(cid);
                    log(`FAIL  ${label}: ${e.message} - retained for retry on the next scheduler pass.`);
                }
            }

            await advanceCursor(cid, "reactivate", toActivate, failedReactivateIds);
        }

    } finally {
        await session.closeAll();
    }

    if (counts.expired || counts.renewed || counts.failed || counts.skipped || counts.reactivated) {
        log(`Finished: expired=${counts.expired}, renewed=${counts.renewed}, reactivated=${counts.reactivated}, skipped=${counts.skipped}, failed=${counts.failed}`);
    } else {
        log("Nothing to expire.");
    }

    return counts;
}


module.exports = {
    SETTINGS,
    run,
    _test: {
        expiredExpr,
        emptyExpr,
        nowInZone,
        monthlyRenewalPromiseSql,
        selectCursorBatch,
        advanceCursor,
        cursorCheckpoint
    }
};
