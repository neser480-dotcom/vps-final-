"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const frontend = fs.readFileSync(path.join(root, "public/assets/js/cross-customer.js"), "utf8");
const controller = fs.readFileSync(path.join(root, "controllers/mikrotik/router-cross.controller.js"), "utf8");

test("Extra MikroTik Users table renders the fields returned by syncPreview", () => {
    assert.match(controller, /pppoe_username:\s*username/);
    assert.match(controller, /status:\s*isInactive\s*\?\s*"inactive"\s*:\s*"active"/);
    assert.match(controller, /payment_status:\s*"N\/A"/);

    assert.match(frontend, /\["pppoe_username",\s*"PPPoE Username"\]/);
    assert.match(frontend, /\["status",\s*"Status"\]/);
    assert.match(frontend, /\["payment_status",\s*"Payment Status"\]/);
    assert.doesNotMatch(frontend, /\["last_logged_out",\s*"Last Logged Out"\]/);
});

test("Cross Customer NetFee queries remain scoped to the selected router and company", () => {
    assert.match(controller, /WHERE mikrotik_id = \?\s+AND company_id = \?/);
    assert.match(controller, /SELECT id, company_id[\s\S]*?FROM mikrotik_servers[\s\S]*?AND company_id = \?/);
});
