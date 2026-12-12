'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');

test('Router Cloud uses only its own GenieACS service and router controller', () => {
  const server = read('router-cloud/server.js');
  const controller = read('router-cloud/controllers/customerRouter.controller.js');
  assert.match(server, /require\(['"]\.\/genieacs\.service['"]\)/);
  assert.match(server, /require\(['"]\.\/controllers\/customerRouter\.controller['"]\)/);
  assert.doesNotMatch(server, /require\(['"]\.\.\/services\/router-management\/genieacs\.service['"]\)/);
  assert.doesNotMatch(server, /require\(['"]\.\.\/controllers\/router-management\/customerRouter\.controller['"]\)/);\n  assert.match(server, /require\(['"]\.\/database['"]\)/);\n  assert.doesNotMatch(server, /require\(['"]\.\.\/config\/database['"]\)/);
  assert.match(controller, /require\(['"]\.\.\/genieacs\.service['"]\)/);
  assert.doesNotMatch(controller, /require\(['"]\.\.\/services\/router-management\/genieacs\.service['"]\)/);\n  assert.match(controller, /require\(['"]\.\.\/database['"]\)/);\n  assert.doesNotMatch(controller, /require\(['"]\.\.\/config\/database['"]\)/);
});

test('Router Cloud controller always scopes router records to the authenticated ISP', () => {
  const controller = read('router-cloud/controllers/customerRouter.controller.js');
  assert.match(controller, /const principal = req && req\.principal/);
  assert.match(controller, /companyId: Number\(req\.principal\.companyId \|\| 0\)/);
  assert.doesNotMatch(controller, /req\.query\.company_id/);
  assert.doesNotMatch(controller, /isSuperAdmin/);
});
