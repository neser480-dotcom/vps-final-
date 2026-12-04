"use strict";

const fs = require("fs");
const path = require("path");
const db = require("../config/database");

const MIGRATIONS = [
    "20261129_payment_sms_inbox.sql",
    "20261129_payment_refunds.sql"
];

async function tableExists(conn, tableName) {
    const [rows] = await conn.execute(
        "SELECT 1 FROM information_schema.tables WHERE table_schema = DATABASE() AND table_name = ? LIMIT 1",
        [tableName]
    );
    return rows.length > 0;
}

async function indexExists(conn, tableName, indexName) {
    const [rows] = await conn.execute(
        "SELECT 1 FROM information_schema.statistics WHERE table_schema = DATABASE() AND table_name = ? AND index_name = ? LIMIT 1",
        [tableName, indexName]
    );
    return rows.length > 0;
}

async function run() {
    const conn = await db.getConnection();

    try {
        if (!(await tableExists(conn, "payment_transactions"))) {
            throw new Error(
                "payment_transactions table is missing. Import the main ISP Billing database first."
            );
        }

        for (const filename of MIGRATIONS) {
            const sql = fs.readFileSync(
                path.join(__dirname, "..", "database", "migrations", filename),
                "utf8"
            );
            await conn.query(sql);
            process.stdout.write("Applied/verified " + filename + "\n");
        }

        const uniqueIndex = "uq_payment_gateway_reference";
        if (!(await indexExists(conn, "payment_transactions", uniqueIndex))) {
            const [duplicates] = await conn.execute(
                `SELECT gateway, gateway_transaction_id, COUNT(*) AS copies
                 FROM payment_transactions
                 WHERE gateway_transaction_id IS NOT NULL
                   AND gateway_transaction_id <> ''
                 GROUP BY gateway, gateway_transaction_id
                 HAVING COUNT(*) > 1
                 LIMIT 20`
            );

            if (duplicates.length) {
                const details = duplicates.map(row =>
                    row.gateway + " / " + row.gateway_transaction_id +
                    " (" + row.copies + " rows)"
                ).join("\n");
                throw new Error(
                    "Duplicate provider references must be reconciled against merchant records before the unique index can be created. No payment rows were changed:\n" +
                    details
                );
            }

            const sql = fs.readFileSync(
                path.join(
                    __dirname, "..", "database", "migrations",
                    "20261130_payment_gateway_reference_unique.sql"
                ),
                "utf8"
            );
            await conn.query(sql);
            process.stdout.write("Applied " +
                "20261130_payment_gateway_reference_unique.sql\n");
        } else {
            process.stdout.write("Verified " + uniqueIndex + "\n");
        }

        for (const table of ["payment_sms_inbox", "payment_refunds"]) {
            if (!(await tableExists(conn, table))) {
                throw new Error("Migration verification failed: " + table + " is missing.");
            }
        }

        if (!(await indexExists(conn, "payment_transactions", uniqueIndex))) {
            throw new Error("Migration verification failed: provider reference unique index is missing.");
        }

        process.stdout.write("Payment database setup is ready.\n");
    } finally {
        conn.release();
    }
}

run()
    .catch(error => {
        console.error("PAYMENT DATABASE SETUP FAILED:");
        console.error(error.message);
        process.exitCode = 1;
    })
    .finally(async () => {
        await db.end();
    });
