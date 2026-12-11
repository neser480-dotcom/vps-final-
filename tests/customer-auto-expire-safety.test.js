"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const db = require("../config/database");
const service = require("../services/customers/customer-auto-expire.service");
const job = require("../services/customers/customerAutoExpireJob");

test("bounded tenant worker never exceeds its configured concurrency", async () => {
    let active = 0;
    let peak = 0;
    const seen = [];
    await job._test.runBounded([1, 2, 3, 4, 5, 6], 2, async item => {
        active++;
        peak = Math.max(peak, active);
        await new Promise(resolve => setImmediate(resolve));
        seen.push(item);
        active--;
    });
    assert.equal(peak, 2);
    assert.deepEqual(seen.sort(), [1, 2, 3, 4, 5, 6]);
});

test("cursor batch wraps to the first page when there are no IDs after the saved cursor", async () => {
    const originalQuery = db.query;
    const calls = [];
    db.query = async (sql, params = []) => {
        calls.push({ sql, params });
        if (sql.startsWith("INSERT IGNORE INTO customer_auto_expire_cursors")) return [{ affectedRows: 0 }, []];
        if (sql.startsWith("SELECT last_customer_id")) return [[{ last_customer_id: 900 }], []];
        if (sql.includes("AND id > ?")) return [[], []];
        if (sql.includes("ORDER BY id ASC LIMIT ?")) return [[{ id: 12 }, { id: 13 }], []];
        throw new Error("Unexpected SQL in cursor test: " + sql);
    };
    try {
        const rows = await service._test.selectCursorBatch(
            33, "expire", "SELECT id FROM customers WHERE company_id = ?", [33], 300
        );
        assert.deepEqual(rows.map(row => row.id), [12, 13]);
        assert.equal(calls.filter(call => call.sql.includes("ORDER BY id ASC LIMIT ?")).length, 2);
        assert.deepEqual(calls[2].params, [33, 33, "expire", 900, 300]);
        assert.deepEqual(calls[3].params, [33, 33, "expire", 300]);
        assert.match(calls[2].sql, /customer_auto_expire_retries/);
    } finally {
        db.query = originalQuery;
    }
});

test("cursor advances to the final selected customer ID", async () => {
    const originalQuery = db.query;
    let seen;
    db.query = async (sql, params) => { seen = { sql, params }; return [{ affectedRows: 1 }, []]; };
    try {
        await service._test.advanceCursor(33, "expire", [{ id: 301 }, { id: 302 }, { id: 303 }]);
        assert.match(seen.sql, /UPDATE customer_auto_expire_cursors/);
        assert.deepEqual(seen.params, [303, 33, "expire"]);
    } finally {
        db.query = originalQuery;
    }
});

test("cursor advances past failed customers so one failure cannot starve later batches", () => {
    const rows = [{ id: 301 }, { id: 302 }, { id: 303 }, { id: 304 }];
    assert.equal(service._test.cursorCheckpoint(rows), 304);
});

test("retry batch selects only currently eligible queued customers and removes stale entries", async () => {
    const originalQuery = db.query;
    const calls = [];
    db.query = async (sql, params = []) => {
        calls.push({ sql, params });
        if (sql.includes("SELECT customer_id")) return [[{ customer_id: 41 }, { customer_id: 42 }], []];
        if (sql.includes("AND id IN (?)")) return [[{ id: 41, company_id: 33 }], []];
        if (sql.startsWith("DELETE FROM customer_auto_expire_retries")) return [{ affectedRows: 1 }, []];
        throw new Error("Unexpected SQL in retry batch test: " + sql);
    };
    try {
        const rows = await service._test.selectRetryBatch(
            33,
            "expire",
            "SELECT id, company_id FROM customers WHERE company_id = ? AND status = 'Active'",
            [33],
            10
        );
        assert.deepEqual(rows.map(row => row.id), [41]);
        assert.deepEqual(calls[0].params, [33, "expire", 10]);
        assert.deepEqual(calls[1].params, [33, [41, 42]]);
        assert.deepEqual(calls[2].params, [33, "expire", [42]]);
    } finally {
        db.query = originalQuery;
    }
});

test("retry scheduling uses bounded exponential backoff and tenant/action/customer identity", async () => {
    const originalQuery = db.query;
    let seen;
    db.query = async (sql, params) => { seen = { sql, params }; return [{ affectedRows: 1 }, []]; };
    try {
        await service._test.scheduleRetry(33, "expire", 41, new Error("router timeout"));
        assert.match(seen.sql, /ON DUPLICATE KEY UPDATE/);
        assert.match(seen.sql, /LEAST\(POWER\(2, LEAST\(attempts, 6\)\), 60\)/);
        assert.deepEqual(seen.params, [33, "expire", 41, "router timeout"]);
    } finally {
        db.query = originalQuery;
    }
});


test("a Month Start failure prevents that ISP's Auto Expire pass and releases its lock", async () => {
    let expireCalled = false;
    let released = false;
    const fakeDb = {
        getConnection: async () => ({
            query: async sql => {
                if (sql.includes("GET_LOCK")) return [[{ ok: 1 }], []];
                if (sql.includes("RELEASE_LOCK")) { released = true; return [[{ ok: 1 }], []]; }
                throw new Error("Unexpected lock SQL: " + sql);
            },
            release: () => {}
        })
    };
    await job.runCompany(33, {
        db: fakeDb,
        monthStart: { run: async () => { throw new Error("schema not ready"); } },
        expireService: { run: async () => { expireCalled = true; } },
        logger: { log() {}, error() {} }
    });
    assert.equal(expireCalled, false);
    assert.equal(released, true);
});

test("an already-completed Month Start permits the tenant's Auto Expire pass", async () => {
    let expireCalled = false;
    const fakeDb = {
        getConnection: async () => ({
            query: async sql => [[{ ok: 1 }], []],
            release: () => {}
        })
    };
    await job.runCompany(44, {
        db: fakeDb,
        monthStart: { run: async () => ({ skipped: true, reason: "already ran this month" }) },
        expireService: { run: async args => { expireCalled = args.companyId === 44; } },
        logger: { log() {}, error() {} }
    });
    assert.equal(expireCalled, true);
});

test("wallet renewal promise calculation preserves billing-cycle anchor", () => {
    const sql = service._test.monthlyRenewalPromiseSql("promise_date", "billing_cycle");
    assert.match(sql, /DATE_ADD\(`billing_cycle`, INTERVAL 1 MONTH\)/);
    assert.match(sql, /DATE_ADD\(`promise_date`, INTERVAL 1 MONTH\)/);
});


test("Auto Connection OFF monthly charges require an idempotent customer-period ledger entry", () => {
    const monthStart = require("../services/customers/customer-month-start.service");
    const sql = monthStart._test.monthlyAutoOffBalanceSetSql("auto_connection", "2026-12");
    assert.ok(sql.includes("COALESCE(`auto_connection`, 1) = 0"));
    assert.match(sql, /monthly_customer_billing_charges/);
    assert.match(sql, /charge\.amount/);
    assert.match(sql, /charge\.period = '2026-12'/);
    assert.equal(monthStart._test.monthlyAutoOffBalanceSetSql("auto_connection", "bad-period"), "");
});
test("overdue Auto Connection OFF customers are marked unpaid without changing connection state", () => {
    const where = service._test.autoOffOverdueWhereSql(
        "auto_connection",
        "(promise_date IS NOT NULL AND promise_date < NOW())",
        "AND NOT (billing_cycle > NOW())",
        "deleted_at"
    );
    assert.match(where, /\`deleted_at\` IS NULL/);
    assert.match(where, /COALESCE\(\`auto_connection\`, 1\) = 0/);
    assert.match(where, /LOWER\(status\) = 'active'/);
    assert.match(where, /promise_date IS NOT NULL AND promise_date < NOW\(\)/);
    assert.match(where, /AND NOT \(billing_cycle > NOW\(\)\)/);
    assert.doesNotMatch(where, /status = 'Expired'|mikrotik/i);
});


test("DATE billing_cycle expiry uses calendar dates and never TIME()", () => {
    const sql = service._test.expiredDateExpr("billing_cycle", "2026-12-11");
    assert.match(sql, /DATE\(\`billing_cycle\`\) < '2026-12-11'/);
    assert.doesNotMatch(sql, /TIME\(/);
});

test("DATETIME promise_date expiry retains time-of-day handling", () => {
    const sql = service._test.expiredExpr(
        "promise_date",
        "2026-12-11 13:00:00",
        "2026-12-11"
    );
    assert.match(sql, /TIME\(\`promise_date\`\) <> '00:00:00'/);
});
