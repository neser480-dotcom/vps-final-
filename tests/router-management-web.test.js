'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');

test('superadmin and company sidebars contain valid Customer Routers links and preserve MikroTik link', () => {
  const html = read('public/partials/sidebar.html');
  assert.match(html, /<a href="\/customer-routers">[\s\S]*?Customer Routers[\s\S]*?<\/a>/);
  assert.match(html, /<a[\s\S]*?href="\/mikrotik"[\s\S]*?MikroTik[\s\S]*?<\/a>/);
  assert.doesNotMatch(html, /<li>\s*<li>/);
  assert.doesNotMatch(html, /<a\s+<a/);
  assert.equal((html.match(/href="\/customer-routers"/g) || []).length, 2);
});

test('customer router web page exposes the management screen and loads its script', () => {
  const html = read('views/router-management/customer-routers.html');
  assert.match(html, /id="routerRows"/);
  assert.match(html, /id="routerSearch"/);
  assert.match(html, /id="refreshBtn"/);
  assert.match(html, /customer-router-management\.js/);
  assert.match(html, /id="enrollPanel"/);
});

test('superadmin company selection reloads the web router list', () => {
  const js = read('public/assets/js/customer-router-management.js');
  assert.match(js, /companyId'\)\.addEventListener\('change',[\s\S]*?load\(\)/);
});

test('web management UI uses server-verified online status and exposes router actions', () => {
  const js = read('public/assets/js/customer-router-management.js');
  assert.match(js, /d\.online_status/);
  for (const action of ['refresh', 'pppoe', 'wifi', 'history']) {
    assert.match(js, new RegExp('data-action="' + action + '"'));
  }
});

test('router management labels have matching Bengali and English translations', () => {
  const en = JSON.parse(read('public/lang/en.json'));
  const bn = JSON.parse(read('public/lang/bn.json'));
  const keys = ['customer_router_remote_management', 'total_linked_routers', 'acs_online',
    'offline_unknown', 'acs_device_discovery_enrollment', 'company_id',
    'discovered_router', 'discover_acs_devices', 'link_router_to_customer',
    'managed_customer_routers', 'all_statuses', 'customer_model_serial_device_id'];
  for (const key of keys) {
    assert.ok(en[key], 'missing English label: ' + key);
    assert.ok(bn[key], 'missing Bengali label: ' + key);
  }
});

test('web route serves the router management page behind existing authentication and permission gates', () => {
  const app = read('app.js');
  assert.match(app, /app\.get\(\s*["']\/customer-routers["'][\s\S]*?requireSoftwareBilling[\s\S]*?requireAuth[\s\S]*?requirePermission\(["']customer_list["']\)[\s\S]*?views["'],\s*["']router-management["']/);
});

test('router enrollment cannot reassign a device across tenants, including concurrent inserts', () => {
  const controller = read('controllers/router-management/customerRouter.controller.js');
  assert.match(controller, /if \(existingLinks\.length\)\s*\{\s*return fail\(res, 409,[\s\S]*?DEVICE_ALREADY_ENROLLED/);
  assert.doesNotMatch(controller, /ON DUPLICATE KEY UPDATE company_id = VALUES\(company_id\)/);
  assert.match(controller, /error\.code === 'ER_DUP_ENTRY'[\s\S]*?DEVICE_ALREADY_ENROLLED/);
});
