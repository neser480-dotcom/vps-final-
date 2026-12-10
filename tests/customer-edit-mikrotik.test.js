"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { applySecretChanges, secretChanges, editedMonthlyBill } = require("../services/customers/customer-manage.service");

const customer = {
    pppoe_username: "u1", pppoe_password: "p1", package_id: 3,
    comments: null, status: "Active"
};
const same = { name: "u1", password: "p1", packageId: 3, profile: "10M", comment: "", status: "Active" };
const params = (c, n) => secretChanges(c, n).params;

test("profile-only edit leaves MikroTik alone", () => {
    assert.deepEqual(params(customer, same), []);
    assert.deepEqual(params({ ...customer, status: "Expired" }, { ...same, status: "Expired" }), []);
});

test("only changed fields are sent", () => {
    assert.deepEqual(params(customer, { ...same, password: "p2" }), ["=password=p2"]);
    assert.deepEqual(params(customer, { ...same, packageId: 4 }), ["=profile=10M"]);
});

test("package change keeps an expired customer blocked", () => {
    const expired = { ...customer, status: "Expired" };
    assert.deepEqual(params(expired, { ...same, status: "Expired", packageId: 4 }), []);
});

test("status change updates profile and disabled flag", () => {
    assert.deepEqual(params(customer, { ...same, status: "Inactive" }), ["=profile=10M", "=disabled=yes"]);
});

test("saving an already inactive customer reasserts disabled=yes", () => {
    const inactive = { ...customer, status: "Inactive" };
    assert.deepEqual(params(inactive, { ...same, status: "Inactive" }), ["=disabled=yes"]);
});


test("special monthly rate survives an edit", () => {
    assert.equal(editedMonthlyBill(customer, { monthly_bill: "450" }, 3, 500), 450);
    assert.equal(editedMonthlyBill(customer, {}, 3, 500), null);
    assert.equal(editedMonthlyBill(customer, {}, 4, 800), 800);
});


test("Inactive disables the PPP secret and disconnects its active session under one router lock", async () => {
    const events = [];
    const api = { write: async (command, args) => { events.push(["write", command, args]); return []; } };
    await applySecretChanges({
        api, routerId: 7, pppoe: "u1",
        params: ["=profile=10M", "=disabled=yes"], status: "Inactive",
        withLock: async (routerId, work) => {
            events.push(["lock-enter", routerId]);
            try { return await work(); }
            finally { events.push(["lock-exit", routerId]); }
        },
        findSecret: async (_api, username) => { events.push(["find", username]); return { ".id": "*A1" }; },
        kick: async (_api, username) => { events.push(["kick", username]); }
    });
    assert.deepEqual(events, [
        ["lock-enter", 7],
        ["find", "u1"],
        ["write", "/ppp/secret/set", ["=.id=*A1", "=profile=10M", "=disabled=yes"]],
        ["kick", "u1"],
        ["lock-exit", 7]
    ]);
});

test("Active status does not disconnect a PPPoE session", async () => {
    let kicked = false;
    await applySecretChanges({
        api: { write: async () => [] }, routerId: 7, pppoe: "u1",
        params: ["=profile=10M", "=disabled=no"], status: "Active",
        withLock: async (_routerId, work) => work(),
        findSecret: async () => ({ ".id": "*A1" }),
        kick: async () => { kicked = true; }
    });
    assert.equal(kicked, false);
});
