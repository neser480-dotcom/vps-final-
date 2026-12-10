"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { createRouterMutationLock } = require("../services/mikrotik/router-mutation-lock");

function createFakeDb() {
    const held = new Set();
    const waiters = new Map();
    return {
        async query(sql, params) {
            if (sql.includes("SELECT ip, port FROM mikrotik_servers")) {
                return [[{ ip: params[0] === 1 ? "ROUTER.EXAMPLE" : "router.example", port: 8728 }], []];
            }
            throw new Error("Unexpected pool query: " + sql);
        },
        async getConnection() {
            return {
                async query(sql, params) {
                    const key = params[0];
                    if (sql.includes("GET_LOCK")) {
                        while (held.has(key)) {
                            await new Promise(resolve => {
                                const queue = waiters.get(key) || [];
                                queue.push(resolve);
                                waiters.set(key, queue);
                            });
                        }
                        held.add(key);
                        return [[{ ok: 1 }], []];
                    }
                    if (sql.includes("RELEASE_LOCK")) {
                        held.delete(key);
                        const queue = waiters.get(key) || [];
                        const next = queue.shift();
                        if (next) next();
                        return [[{ ok: 1 }], []];
                    }
                    throw new Error("Unexpected connection query: " + sql);
                },
                release() {}
            };
        }
    };
}

test("shared physical router endpoint serializes mutations across router records", async () => {
    const db = createFakeDb();
    const lock = createRouterMutationLock({ db });
    let active = 0;
    let peak = 0;
    const work = async () => {
        active++;
        peak = Math.max(peak, active);
        await new Promise(resolve => setTimeout(resolve, 5));
        active--;
    };

    await Promise.all([
        lock.withRouterMutationLock(1, work),
        lock.withRouterMutationLock(2, work)
    ]);

    assert.equal(peak, 1);
});

test("mutation lock releases its database connection after work throws", async () => {
    let released = false;
    let lockReleased = false;
    const db = {
        async query() { return [[{ ip: "router.example", port: 8728 }], []]; },
        async getConnection() {
            return {
                async query(sql) {
                    if (sql.includes("GET_LOCK")) return [[{ ok: 1 }], []];
                    if (sql.includes("RELEASE_LOCK")) { lockReleased = true; return [[{ ok: 1 }], []]; }
                    throw new Error("Unexpected SQL");
                },
                release() { released = true; }
            };
        }
    };
    const lock = createRouterMutationLock({ db });

    await assert.rejects(
        lock.withRouterMutationLock(7, async () => { throw new Error("operation failed"); }),
        /operation failed/
    );
    assert.equal(lockReleased, true);
    assert.equal(released, true);
});

test("invalid or missing router endpoints fail closed before mutation", async () => {
    const db = {
        async query() { return [[], []]; },
        async getConnection() { throw new Error("must not open a lock connection"); }
    };
    const lock = createRouterMutationLock({ db });
    await assert.rejects(lock.withRouterMutationLock(999, async () => {}), /MikroTik server not found/);
});
