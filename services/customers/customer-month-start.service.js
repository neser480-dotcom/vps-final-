"use strict";

/*
|--------------------------------------------------------------------------
| CUSTOMER MONTH START
|--------------------------------------------------------------------------
| Runs once per month, on or after the 1st (Asia/Dhaka), on the first\n| scheduler pass after the configured day.
|
| For every customer (not deleted, all companies):
|   - payment_status -> 'paid' if the balance covers one month, else 'unpaid'
|   - balance        -> normal wallet is preserved; Auto Connection OFF customers accrue the monthly bill
|   - promise_date   -> the customer's billing-cycle day (and time) in the
|                       new month. Billing day 3 -> promise 3rd of this month.
|                       Day 31 in a 30-day month -> last day of the month.
|                       No valid billing_cycle -> promise_date cleared (NULL).
|                       A promise_date that is already LATER is kept (day left unchanged).
|                       Auto Connection OFF customers still accrue their monthly bill.
|
| NOT touched:
|   - billing_cycle  (stays on the same day)
|   - status         (Active stays Active; customer-auto-expire.service.js
|                     expires them after billing/promise date passes)
|
| Safety:
|   - monthly_billing_runs   : one row per month, so it can never run twice
|   - monthly_billing_snapshots : old balance / payment_status / promise_date
|                                 of every customer, so nothing is lost
|--------------------------------------------------------------------------
*/

const db = require("../../config/database");

function monthlyAutoOffBalanceSetSql(autoCol, period) {
    if (!autoCol || !/^\d{4}-(0[1-9]|1[0-2])$/.test(String(period || ""))) return "";
    return `balance = CASE
                 WHEN COALESCE(\`${autoCol}\`, 1) = 0
                      AND EXISTS (
                          SELECT 1 FROM monthly_customer_billing_charges charge
                          WHERE charge.company_id = customers.company_id
                            AND charge.customer_id = customers.id
                            AND charge.period = '${period}'
                            AND charge.source <> 'catchup_reversed'
                      )
                 THEN COALESCE(balance, 0) - (
                     SELECT charge.amount FROM monthly_customer_billing_charges charge
                     WHERE charge.company_id = customers.company_id
                       AND charge.customer_id = customers.id
                       AND charge.period = '${period}'
                       AND charge.source <> 'catchup_reversed'
                     LIMIT 1
                 )
                 ELSE balance
             END,`;
}

const SETTINGS = {
    TIMEZONE: "Asia/Dhaka",
    RUN_ON_DAY: 1,            /* earliest day of month the first scheduler pass may run it */
    RESET_BALANCE: false      /* wallet rule: balance is real money, never wiped */
};

function nowInZone(timeZone) {

    const stamp = new Intl.DateTimeFormat("sv-SE", {
        timeZone,
        year: "numeric", month: "2-digit", day: "2-digit",
        hour: "2-digit", minute: "2-digit", second: "2-digit",
        hour12: false
    }).format(new Date());

    return {
        period: stamp.slice(0, 7),            /* YYYY-MM */
        day: Number(stamp.slice(8, 10))
    };
}

async function hasColumn(table, name) {

    const [cols] = await db.query(`SHOW COLUMNS FROM \`${table}\``);

    return cols.some(c => c.Field === name);
}

async function ensureTables() {
    // Schema changes are delivered by an explicit migration, never by a
    // tenant scheduler. This avoids concurrent ALTER TABLE operations when
    // several ISPs reach Month Start together.
    const runsHasCompany = await hasColumn("monthly_billing_runs", "company_id");
    const snapshotsHaveCompany = await hasColumn("monthly_billing_snapshots", "company_id");
    if (!runsHasCompany || !snapshotsHaveCompany) {
        throw new Error("Month Start schema migration is required before billing can run.");
    }

    const [runIndexes] = await db.query(
        "SHOW INDEX FROM monthly_billing_runs WHERE Key_name = 'PRIMARY'"
    );
    const primaryColumns = runIndexes
        .sort((a, b) => Number(a.Seq_in_index) - Number(b.Seq_in_index))
        .map(x => x.Column_name);
    if (primaryColumns.join(",") !== "company_id,period") {
        throw new Error("monthly_billing_runs must use PRIMARY KEY (company_id, period). Apply the Month Start migration.");
    }

    const [chargeColumns] = await db.query("SHOW COLUMNS FROM monthly_customer_billing_charges");
    const chargeNames = new Set(chargeColumns.map(column => column.Field));
    if (!["company_id", "customer_id", "period", "amount", "source"].every(name => chargeNames.has(name))) {
        throw new Error("monthly_customer_billing_charges schema is incomplete. Apply the monthly customer charge ledger migration.");
    }

    const [cursorColumns] = await db.query("SHOW COLUMNS FROM customer_auto_expire_cursors");
    const cursorNames = new Set(cursorColumns.map(column => column.Field));
    if (!["company_id", "action", "last_customer_id", "updated_at"].every(name => cursorNames.has(name))) {
        throw new Error("customer_auto_expire_cursors schema is incomplete.");
    }
}

async function run({ companyId, log = console.log, settings = {}, force = false, dryRun = false } = {}) {

    const cid = Number(companyId);
    if (!Number.isSafeInteger(cid) || cid <= 0) {
        throw new Error("A valid companyId is required for Month Start");
    }

    const cfg = { ...SETTINGS, ...settings };

    const { period, day } = nowInZone(cfg.TIMEZONE);

    /*
     * If the app / scheduler was offline on RUN_ON_DAY, do not miss the
     * month's billing baseline. Run on the first scheduler pass ON or AFTER
     * the configured day; monthly_billing_runs still guarantees one run only.
     */
    if (!force && !dryRun && day < cfg.RUN_ON_DAY) {
        return { skipped: true, reason: "before the run day" };
    }

    if (!dryRun) await ensureTables();

    const notDeleted = (await hasColumn("customers", "deleted_at"))
        ? "deleted_at IS NULL"
        : "1 = 1";

    /* new promise_date = billing_cycle day + time, inside the new month */
    const computed =
        `(CASE WHEN billing_cycle IS NULL OR billing_cycle <= '1000-01-01' THEN NULL
               ELSE TIMESTAMP(
                      CONCAT('${period}', '-',
                             LPAD(LEAST(DAY(billing_cycle), DAY(LAST_DAY('${period}-01'))), 2, '0')),
                      CASE
                          WHEN billing_cycle REGEXP '^[0-9]{4}-[0-9]{2}-[0-9]{2} [0-9]{2}:[0-9]{2}:[0-9]{2}$'
                          THEN TIME(billing_cycle)
                          ELSE '00:00:00'
                      END
                    )
          END)`;

    /*
     * A customer whose promise_date is already LATER than the new one keeps
     * that promise_date. Auto Connection OFF billing still accrues independently.
     */
    const keepsExtension =
        `(promise_date IS NOT NULL AND promise_date > COALESCE(${computed}, NOW()))`;

    const promiseSql =
        `CASE WHEN ${keepsExtension} THEN promise_date ELSE ${computed} END`;

    /*
     * Only customers whose billing_cycle falls in this month (or earlier) are
     * due now. Customers prepaid into a LATER month stay paid.
     */
    const dueThisMonth =
        `(billing_cycle IS NULL OR billing_cycle <= '1000-01-01'
          OR billing_cycle < DATE_ADD('${period}-01', INTERVAL 1 MONTH))`;

    const autoCol = await (async () => {
        const candidates = ["auto_connection", "automatic_connection", "connection_enabled", "auto_connect", "connection_on"];
        const [cols] = await db.query("SHOW COLUMNS FROM customers");
        const have = new Set(cols.map(column => column.Field));
        return candidates.find(column => have.has(column)) || null;
    })();

    const balanceSet = cfg.RESET_BALANCE
        ? `balance = CASE WHEN ${keepsExtension} THEN balance ELSE 0 END,`
        : monthlyAutoOffBalanceSetSql(autoCol, period);

    /*
     * DRY RUN: only counts, changes nothing.
     */
    if (dryRun) {

        const [[row]] = await db.query(
            `SELECT
                COUNT(*) AS customers_affected,
                SUM(CASE WHEN COALESCE(monthly_bill, 0) > 0
                          AND COALESCE(balance, 0) >= COALESCE(monthly_bill, 0)
                         THEN 1 ELSE 0 END) AS will_become_paid,
                SUM(CASE WHEN COALESCE(monthly_bill, 0) > 0
                          AND COALESCE(balance, 0) >= COALESCE(monthly_bill, 0)
                         THEN 0 ELSE 1 END) AS will_become_unpaid,
                SUM(CASE WHEN (${promiseSql}) IS NOT NULL
                          AND (${promiseSql}) < NOW() THEN 1 ELSE 0 END) AS promise_date_already_passed
             FROM customers
             WHERE company_id = ? AND ${notDeleted} AND ${dueThisMonth}`,
            [cid]
        );

        return { dryRun: true, company_id: cid, period, ...row };
    }

    const conn = await db.getConnection();

    try {

        await conn.beginTransaction();

        const [mark] = await conn.query(
            "INSERT IGNORE INTO monthly_billing_runs (company_id, period, ran_at, affected) VALUES (?, ?, NOW(), 0)",
            [cid, period]
        );

        if (!mark.affectedRows) {
            await conn.rollback();
            return { skipped: true, reason: "already ran this month" };
        }

        await conn.query(
            `INSERT INTO monthly_billing_snapshots
                (period, customer_id, company_id, balance, payment_status, promise_date)
             SELECT ?, id, company_id, balance, payment_status, promise_date
             FROM customers
             WHERE company_id = ? AND ${notDeleted}`,
            [period, cid]
        );

        /*
         * Record every Auto Connection OFF monthly charge before changing
         * balances. The unique (company, customer, period) key makes retries
         * and reviewed catch-up runs idempotent.
         */
        if (autoCol) {
            await conn.query(
                `INSERT IGNORE INTO monthly_customer_billing_charges
                    (company_id, customer_id, period, amount, source)
                 SELECT company_id, id, ?, monthly_bill, 'month_start'
                 FROM customers
                 WHERE company_id = ? AND ${notDeleted}
                   AND COALESCE(\`${autoCol}\`, 1) = 0
                   AND COALESCE(monthly_bill, 0) > 0
                   AND ${dueThisMonth}`,
                [period, cid]
            );
        }

        /* balance is assigned BEFORE promise_date so it still sees the old promise_date */
        const [upd] = await conn.query(
            `UPDATE customers
             SET payment_status = CASE
                     WHEN COALESCE(monthly_bill, 0) > 0 AND COALESCE(balance, 0) >= COALESCE(monthly_bill, 0)
                     THEN 'paid' ELSE 'unpaid' END,
                 ${balanceSet}
                 promise_date = ${promiseSql}
             WHERE company_id = ? AND ${notDeleted} AND ${dueThisMonth}`,
            [cid]
        );

        await conn.query(
            "UPDATE monthly_billing_runs SET affected = ? WHERE company_id = ? AND period = ?",
            [upd.affectedRows, cid, period]
        );

        await conn.commit();

        log(`Month start ${period}: ${upd.affectedRows} customers -> unpaid, promise = billing day (longer promise kept)` +
            (cfg.RESET_BALANCE ? ", balance 0" : ""));

        try {
            await db.query(
                `INSERT INTO activity_logs
                    (user_id, company_id, customer_id, action, description, module, created_at)
                 SELECT 0, company_id, 0, 'month_start',
                        CONCAT('Month start ${period}: ', COUNT(*), ' customers set unpaid'),
                        'customers', NOW()
                 FROM customers
                 WHERE company_id = ? AND ${notDeleted}
                 GROUP BY company_id`,
                [cid]
            );
        } catch (_) {}

        return { skipped: false, period, affected: upd.affectedRows };

    } catch (e) {

        try { await conn.rollback(); } catch (_) {}

        throw e;

    } finally {
        conn.release();
    }
}

module.exports = { SETTINGS, run, _test: { monthlyAutoOffBalanceSetSql } };
