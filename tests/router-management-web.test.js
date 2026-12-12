'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');

test('company sidebar contains one valid Customer Routers link and preserves MikroTik link', () => {
  const html = read('public/partials/sidebar.html');
  assert.match(html, /<a href="\/customer-routers">[\s\S]*?Customer Routers[\s\S]*?<\/a>/);
  assert.match(html, /<a[\s\S]*?href="\/mikrotik"[\s\S]*?MikroTik[\s\S]*?<\/a>/);
  assert.doesNotMatch(html, /<li>\s*<li>/);
  assert.doesNotMatch(html, /<a\s+<a/);
  assert.equal((html.match(/href="\/customer-routers"/g) || []).length, 1);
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
