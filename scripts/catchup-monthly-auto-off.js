"use strict";

const fs = require("fs");
const db = require("../config/database");

function parseArgs(argv) {
    const out = {};
    for (const arg of argv) {
        const match = arg.match(/^--([^=]+)(?:=(.*))?$/);
        if (match) out[match[1]] = match[2] === undefined ? true : match[2];
    }
    return out;
}

function validateManifest(manifest, companyId, period) {
    if (!Array.isArray(manifest) || manifest.length === 0) {
        throw new Error("Manifest must be a non-empty JSON array.");
    }
    const seen = new Set();
    return manifest.map((item, index) => {
        const customerId = Number(item.customer_id);
        const amount = Number(item.amount);
        const expectedBalance = Number(item.expected_balance);
        if (!Number.isSafeInteger(customerId) || customerId <= 0) {
            throw new Error(`Invalid customer_id at manifest row ${index + 1}`);
        }
        if (seen.has(customerId)) throw new Error(`Duplicate customer_id ${customerId}`);
        seen.add(customerId);
        if (!Number.isFinite(amount) || amount <= 0 || !Number.isFinite(expectedBalance)) {
            throw new Error(`Invalid amount/expected_balance for customer ${customerId}`);
        }
        return { customer_id: customerId, amount: amount.toFixed(2), expected_balance: expectedBalance.toFixed(2), company_id: companyId, period };
    });
}

async function main(argv = process.argv.slice(2)) {
    const args = parseArgs(argv);
    const companyId = Number(args.company);
    const period = String(args.period || "");
    if (!Number.isSafeInteger(companyId) || companyId <= 0) throw new Error("--company=<positive id> is required");
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(period)) throw new Error("--period=YYYY-MM is required");
    const [runRows] = await db.query(
        "SELECT company_id, period FROM monthly_billing_runs WHERE company_id = ? AND period = ?",
        [companyId, period]
    );
    if (!runRows.length) throw new Error("The original Month Start run does not exist for this company and period.");

    if (!args.manifest) {
        const [rows] = await db.query(
            `SELECT c.id AS customer_id, c.name, c.monthly_bill, c.balance,
                    c.payment_status, c.promise_date, c.billing_cycle,
                    EXISTS(SELECT 1 FROM monthly_customer_billing_charges l
                           WHERE l.company_id = c.company_id AND l.customer_id = c.id AND l.period = ?) AS already_charged,
                    (SELECT COUNT(*) FROM monthly_billing_snapshots s
                     WHERE s.company_id = c.company_id AND s.customer_id = c.id AND s.period = ?) AS snapshot_count
             FROM customers c
             WHERE c.company_id = ? AND c.deleted_at IS NULL
               AND COALESCE(c.auto_connection, 1) = 0
               AND COALESCE(c.monthly_bill, 0) > 0
               AND (c.billing_cycle IS NULL OR c.billing_cycle <= '1000-01-01'
                    OR c.billing_cycle < DATE_ADD(CONCAT(?, '-01'), INTERVAL 1 MONTH))
             ORDER BY c.id`,
            [period, period, companyId, period]
        );
        console.log(JSON.stringify({
            mode: "DRY_RUN_ONLY",
            company_id: companyId,
            period,
            note: "No balances changed. Review snapshots/payment history. Build a manifest only for charges independently verified as not previously applied.",
            customers: rows
        }, null, 2));
        return;
    }

    const raw = JSON.parse(fs.readFileSync(args.manifest, "utf8"));
    const manifest = validateManifest(raw, companyId, period);
    if (!args.apply) {
        console.log(JSON.stringify({ mode: "MANIFEST_VALIDATED_NO_CHANGES", company_id: companyId, period, entries: manifest }, null, 2));
        return;
    }
    if (args.confirm !== `${companyId}:${period}`) {
        throw new Error(`Applying requires --confirm=${companyId}:${period}`);
    }

    const conn = await db.getConnection();
    try {
        await conn.beginTransaction();
        const [runLock] = await conn.query(
            "SELECT company_id FROM monthly_billing_runs WHERE company_id = ? AND period = ? FOR UPDATE",
            [companyId, period]
        );
        if (!runLock.length) throw new Error("Month Start run disappeared; aborting.");

        const [year, month] = period.split("-").map(Number);
        const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
        const periodEnd = `${period}-${String(lastDay).padStart(2, "0")}`;
        for (const item of manifest) {
            const [[customer]] = await conn.query(
                `SELECT id, company_id, auto_connection, monthly_bill, balance, billing_cycle, deleted_at
                 FROM customers WHERE id = ? AND company_id = ? FOR UPDATE`,
                [item.customer_id, companyId]
            );
            if (!customer || customer.deleted_at || Number(customer.auto_connection) !== 0) {
                throw new Error(`Customer ${item.customer_id} is missing, deleted, or Auto Connection is not OFF.`);
            }
            const [[existingCharge]] = await conn.query(
                `SELECT amount FROM monthly_customer_billing_charges
                 WHERE company_id = ? AND customer_id = ? AND period = ? FOR UPDATE`,
                [companyId, item.customer_id, period]
            );
            if (existingCharge) continue;
            if (Number(customer.monthly_bill).toFixed(2) !== item.amount) {
                throw new Error(`Customer ${item.customer_id} monthly_bill changed; rebuild manifest.`);
            }
            if (Number(customer.balance).toFixed(2) !== item.expected_balance) {
                throw new Error(`Customer ${item.customer_id} balance changed; rebuild manifest and review payments.`);
            }
            if (customer.billing_cycle && String(customer.billing_cycle).slice(0, 10) > periodEnd) {
                throw new Error(`Customer ${item.customer_id} billing cycle is after the target period.`);
            }
            const [insert] = await conn.query(
                `INSERT IGNORE INTO monthly_customer_billing_charges
                    (company_id, customer_id, period, amount, source)
                 VALUES (?, ?, ?, ?, 'catchup')`,
                [companyId, item.customer_id, period, item.amount]
            );
            if (insert.affectedRows === 1) {
                const [update] = await conn.query(
                    `UPDATE customers SET balance = COALESCE(balance, 0) - ?,
                         payment_status = CASE WHEN COALESCE(balance, 0) >= ? THEN 'paid' ELSE 'unpaid' END
                     WHERE id = ? AND company_id = ? AND COALESCE(auto_connection, 1) = 0
                       AND deleted_at IS NULL AND balance = ?`,
                    [item.amount, item.amount, item.customer_id, companyId, item.expected_balance]
                );
                if (update.affectedRows !== 1) throw new Error(`Customer ${item.customer_id} changed during catch-up; transaction aborted.`);
            }
        }
        await conn.commit();
        console.log(`Catch-up complete: company=${companyId}, period=${period}, manifest_rows=${manifest.length}. Existing ledger rows were not charged again.`);
    } catch (error) {
        await conn.rollback();
        throw error;
    } finally {
        conn.release();
    }
}

if (require.main === module) {
    main().catch(error => {
        console.error("[monthly-catchup]", error.message);
        process.exitCode = 1;
    });
}

module.exports = { parseArgs, validateManifest };
