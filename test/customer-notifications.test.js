"use strict";

/* Focused, DB-free tests for customer notification persistence and device handling. */
const assert = require("assert");
const Module = require("module");
const crypto = require("crypto");

const calls = [];
let settingsRows = [];
let insertAffectedRows = 1;
let deviceRows = [];
let listRows = [];
let unreadCount = 0;

async function execute(sql, params = []) {
    const normalized = sql.replace(/\\s+/g, " ").trim();
    calls.push({ sql: normalized, params });
    if (normalized.startsWith("SELECT * FROM customer_notification_settings")) {
        return [settingsRows];
    }
    if (normalized.startsWith("INSERT IGNORE INTO customer_notifications")) {
        return [{ affectedRows: insertAffectedRows, insertId: insertAffectedRows ? 7 : 0 }];
    }
    if (normalized.startsWith("SELECT id, fcm_token FROM customer_notification_devices")) {
        return [deviceRows];
    }
    if (normalized.startsWith("INSERT INTO customer_notification_devices")) {
        return [{ affectedRows: 1 }];
    }
    if (normalized.startsWith("UPDATE customer_notification_devices SET is_active = 0")) {
        return [{ affectedRows: 1 }];
    }
    if (normalized.startsWith("SELECT id, notification_type, title, body, data_json")) {
        return [listRows];
    }
    if (normalized.startsWith("SELECT COUNT(*) AS unread")) {
        return [[{ unread: unreadCount }]];
    }
    if (normalized.startsWith("UPDATE customer_notifications SET is_read = 1")) {
        return [{ affectedRows: 1 }];
    }
    throw new Error("Unexpected SQL in notification test: " + normalized);
}

const fakeDb = { execute, query: execute };
const originalLoad = Module._load;
Module._load = function (request, parent, ...rest) {
    if (request.endsWith("config/database")) return fakeDb;
    return originalLoad.call(this, request, parent, ...rest);
};

const service = require("../services/notifications/customerNotification.service");
Module._load = originalLoad;

function lastCall(prefix) {
    return calls.filter(c => c.sql.startsWith(prefix)).at(-1);
}

(async () => {
    let passed = 0;
    const ok = name => { passed += 1; console.log("  ✓", name); };

    settingsRows = [];
    const defaults = await service.getSettings(33);
    assert.strictEqual(defaults.notifications_enabled, 1);
    assert.strictEqual(defaults.due_days_before, 3);
    assert.strictEqual(defaults.due_reminder_time, "09:00:00");
    assert.strictEqual(defaults.overdue_repeat_days, 1);
    ok("missing company settings use safe documented defaults");

    settingsRows = [{ notifications_enabled: 0, due_reminders_enabled: 1 }];
    let result = await service.sendToCustomer({
        companyId: 33, customerPk: 100, type: "due_reminder", title: "Due", body: "Pay"
    });
    assert.deepStrictEqual(result, { created: false, sent: 0 });
    assert.strictEqual(calls.some(c => c.sql.startsWith("INSERT IGNORE INTO customer_notifications")), false);
    ok("globally disabled notifications do not create inbox rows");

    settingsRows = [{ notifications_enabled: 1, due_reminders_enabled: 0 }];
    result = await service.sendToCustomer({
        companyId: 33, customerPk: 100, type: "due_reminder", title: "Due", body: "Pay"
    });
    assert.deepStrictEqual(result, { created: false, sent: 0 });
    ok("disabled notification category is respected");

    settingsRows = [{ notifications_enabled: 1, recharge_notifications_enabled: 1 }];
    deviceRows = [];
    result = await service.sendToCustomer({
        companyId: 33, customerPk: 100, type: "recharge",
        title: "Recharge", body: "Success", dedupeKey: "recharge:tx-1",
        data: { route: "payment", amount: 100 }
    });
    assert.deepStrictEqual(result, { created: true, sent: 0 });
    const insert = lastCall("INSERT IGNORE INTO customer_notifications");
    assert.strictEqual(insert.params[0], 33);
    assert.strictEqual(insert.params[1], 100);
    assert.strictEqual(insert.params[6], "recharge:tx-1");
    assert.deepStrictEqual(JSON.parse(insert.params[5]), { route: "payment", amount: 100 });
    ok("notification is persisted with company/customer scope, data and dedupe key");

    insertAffectedRows = 0;
    const beforeDuplicate = calls.length;
    result = await service.sendToCustomer({
        companyId: 33, customerPk: 100, type: "recharge",
        title: "Recharge", body: "Success", dedupeKey: "recharge:tx-1"
    });
    assert.deepStrictEqual(result, { created: false, sent: 0 });
    assert.strictEqual(calls.length, beforeDuplicate + 2);
    ok("duplicate dedupe key exits without querying devices or sending again");

    insertAffectedRows = 1;
    const beforeInvalid = calls.length;
    result = await service.sendToCustomer({
        companyId: 0, customerPk: 100, type: "recharge", title: "x", body: "y"
    });
    assert.deepStrictEqual(result, { created: false, sent: 0 });
    assert.strictEqual(calls.length, beforeInvalid);
    ok("invalid tenant/customer input is rejected before database access");

    await assert.rejects(
        service.registerDevice({ companyId: 33, customerPk: 100, token: "short" }),
        error => error.status === 400
    );
    ok("short FCM tokens are rejected with HTTP 400");

    const token = "fcm-device-token-value-long-enough-for-test";
    await service.registerDevice({
        companyId: 33, customerPk: 100, token, platform: "web", deviceName: "Browser"
    });
    const register = lastCall("INSERT INTO customer_notification_devices");
    assert.strictEqual(register.params[0], 33);
    assert.strictEqual(register.params[1], 100);
    assert.strictEqual(register.params[2], crypto.createHash("sha256").update(token).digest("hex"));
    assert.strictEqual(register.params[3], token);
    assert.strictEqual(register.params[4], "web");
    ok("device registration stores SHA-256 token hash and platform metadata");

    await service.unregisterDevice({ companyId: 33, customerPk: 100, token });
    const unregister = lastCall("UPDATE customer_notification_devices SET is_active = 0");
    assert.deepStrictEqual(unregister.params, [
        33, 100, crypto.createHash("sha256").update(token).digest("hex")
    ]);
    ok("device unregister is scoped to company/customer and token hash");

    listRows = [{
        id: 9, notification_type: "payment", title: "Paid", body: "Thanks",
        data_json: '{"route":"payment"}', is_read: 0
    }];
    unreadCount = 1;
    const inbox = await service.listForCustomer(33, 100, 999);
    assert.strictEqual(inbox.notifications.length, 1);
    assert.deepStrictEqual(inbox.notifications[0].data, { route: "payment" });
    assert.strictEqual(inbox.unread, 1);
    const list = lastCall("SELECT id, notification_type, title, body, data_json");
    assert.match(list.sql, /LIMIT 100$/);
    assert.deepStrictEqual(list.params, [33, 100]);
    ok("inbox parses JSON, returns unread count and caps page size at 100");

    await service.markRead(33, 100, 9);
    assert.deepStrictEqual(lastCall("UPDATE customer_notifications SET is_read = 1").params, [9, 33, 100]);
    await service.markRead(33, 100);
    assert.deepStrictEqual(lastCall("UPDATE customer_notifications SET is_read = 1").params, [33, 100]);
    ok("single and bulk read updates remain tenant/customer scoped");

    console.log("\\nALL " + passed + " CUSTOMER NOTIFICATION CHECKS PASSED");
})().catch(error => {
    console.error("FAIL:", error);
    process.exitCode = 1;
});
