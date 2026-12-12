'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');

test('Router Cloud runs as a separate server without importing the billing Express app', () => {
  const server = read('router-cloud/server.js');
  assert.match(server, /require\(['"]express['"]\)/);
  assert.match(server, /ROUTER_CLOUD_PORT/);
  assert.doesNotMatch(server, /require\(['"]\.\.\/app['"]\)/);
  assert.doesNotMatch(server, /app\.use\(['"]\/api\/billing/);
});

test('Router Cloud uses a separate host-only session cookie and independent session table', () => {
  const server = read('router-cloud/server.js');
  assert.match(server, /const COOKIE_NAME = 'routercloud\.sid'/);
  assert.match(server, /tableName: 'router_cloud_sessions'/);
  assert.match(server, /sameSite: 'lax'/);
  assert.match(server, /httpOnly: true/);
  assert.match(server, /secure: COOKIE_SECURE/);
  assert.doesNotMatch(server, /domain\s*:/i);
});

test('Router Cloud revalidates active account and tenant identity on each API request', () => {
  const server = read('router-cloud/server.js');
  assert.match(server, /async function requireRouterAuth/);
  assert.match(server, /loadActiveUser\(req\.session\.user_id\)/);
  assert.match(server, /req\.session\.company_id = principal\.companyId/);
  assert.match(server, /routerApi\.use\(requireRouterAuth\)/);
});

test('unassigned device discovery and enrollment are Super Admin only', () => {
  const server = read('router-cloud/server.js');
  assert.match(server, /routerApi\.get\('\/discover', requireSuperAdmin/);
  assert.match(server, /routerApi\.post\('\/enroll', requireCsrf, requireSuperAdmin/);
});

test('all Router Cloud state-changing router APIs require CSRF validation', () => {
  const server = read('router-cloud/server.js');
  for (const route of ['/enroll', '/devices/:id/pppoe', '/devices/:id/wifi', '/devices/:id/refresh']) {
    const line = server.split('\n').find(item => item.includes("routerApi.post('" + route));
    assert.ok(line, 'missing route: ' + route);
    assert.match(line, /requireCsrf/);
  }
});

test('Router Cloud interface contains only router management surfaces', () => {
  const html = read('router-cloud/public/index.html');
  const js = read('router-cloud/public/app.js');
  assert.match(html, /Router Inventory/);
  assert.match(html, /ACS Discovery/);
  assert.match(js, /PPPoE settings/);
  assert.match(js, /Wi-Fi settings/);
  assert.doesNotMatch(html, /Recharge|Invoice|Wallet|Payment Gateway|Monthly Bill/i);
  assert.doesNotMatch(js, /\/api\/billing|\/api\/payment|recharge/i);
});

test('billing app no longer exposes the legacy customer-router page or menu', () => {
  const app = read('app.js');
  const sidebar = read('public/partials/sidebar.html');
  assert.doesNotMatch(app, /app\.get\(\s*["']\/customer-routers["']/);
  assert.doesNotMatch(sidebar, /href=["']\/customer-routers["']/);
  assert.doesNotMatch(app, /app\.use\(\s*["']\/api\/customer-routers["']/);
  assert.equal(fs.existsSync(path.join(root, 'views/router-management/customer-routers.html')), false);
  assert.equal(fs.existsSync(path.join(root, 'public/assets/js/customer-router-management.js')), false);
  assert.equal(fs.existsSync(path.join(root, 'public/assets/css/customer-router-management.css')), false);
});
