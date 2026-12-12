'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');

test('legacy Customer Routers page, API mount and sidebar menu are removed from billing', () => {
  const app = read('app.js');
  const sidebar = read('public/partials/sidebar.html');
  assert.doesNotMatch(app, /app\.get\(\s*["']\/customer-routers["']/);
  assert.doesNotMatch(app, /app\.use\(\s*["']\/api\/customer-routers["']/);
  assert.doesNotMatch(sidebar, /href=["']\/customer-routers["']/);
  assert.equal(fs.existsSync(path.join(root, 'views/router-management/customer-routers.html')), false);
  assert.equal(fs.existsSync(path.join(root, 'public/assets/js/customer-router-management.js')), false);
  assert.equal(fs.existsSync(path.join(root, 'public/assets/css/customer-router-management.css')), false);
});

test('MikroTik billing navigation remains available after removing customer router menu', () => {
  const sidebar = read('public/partials/sidebar.html');
  assert.match(sidebar, /href=["']\/mikrotik["']/);
});

test('Router Cloud is the standalone customer router management surface', () => {
  const html = read('router-cloud/public/index.html');
  const js = read('router-cloud/public/app.js');
  assert.match(html, /Router Inventory/);
  assert.match(html, /CWMP \/ TR-069 Setup/);
  assert.doesNotMatch(html, /ACS Discovery|SUPER ADMIN ONLY/);
  assert.match(js, /PPPoE settings/);
  assert.match(js, /Wi-Fi settings/);
  assert.doesNotMatch(html + js, /Recharge|Invoice|Wallet|Payment Gateway|Monthly Bill/i);
});

test('router enrollment cannot reassign a device across tenants, including concurrent inserts', () => {
  const controller = read('controllers/router-management/customerRouter.controller.js');
  assert.match(controller, /if \(existingLinks\.length\)\s*\{\s*return fail\(res, 409,[\s\S]*?DEVICE_ALREADY_ENROLLED/);
  assert.doesNotMatch(controller, /ON DUPLICATE KEY UPDATE company_id = VALUES\(company_id\)/);
  assert.match(controller, /error\.code === 'ER_DUP_ENTRY'[\s\S]*?DEVICE_ALREADY_ENROLLED/);
});
