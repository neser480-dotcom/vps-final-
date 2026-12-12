'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { normalizeRole, isAllowedRole, isAdminRole, buildPrincipal } = require('../router-cloud/auth');

test('normalizes role spellings consistently', () => {
  assert.equal(normalizeRole('Super Admin'), 'superadmin');
  assert.equal(normalizeRole('super_admin'), 'superadmin');
  assert.equal(normalizeRole('Company-Admin'), 'companyadmin');
});

test('accepts only roles already supported by the AmaderBill login', () => {
  for (const role of ['super_admin', 'admin', 'manager', 'collector', 'staff', 'employee', 'reseller']) {
    assert.equal(isAllowedRole(role), true, role);
  }
  assert.equal(isAllowedRole('customer'), false);
  assert.equal(isAllowedRole('unknown'), false);
});

test('recognizes administrator roles for router permission checks', () => {
  assert.equal(isAdminRole('super_admin'), true);
  assert.equal(isAdminRole('admin'), true);
  assert.equal(isAdminRole('owner'), true);
  assert.equal(isAdminRole('manager'), false);
});

test('builds tenant principal from the database user, not request parameters', () => {
  const principal = buildPrincipal({
    id: 41, username: 'isp-owner', role: 'manager',
    company_id: 33, status: 'active', fullname: 'ISP Owner'
  });
  assert.deepEqual(principal, {
    userId: 41, username: 'isp-owner', role: 'manager',
    companyId: 33, isSuperAdmin: false, displayName: 'ISP Owner'
  });
  assert.throws(() => buildPrincipal({
    id: 41, username: 'isp-owner', role: 'manager',
    company_id: 0, status: 'active'
  }), /company/i);
});

test('super admin principal is not bound to an ISP company', () => {
  const principal = buildPrincipal({
    id: 1, username: 'root', role: 'super_admin',
    company_id: null, status: 'active', fullname: 'Super Admin'
  });
  assert.equal(principal.isSuperAdmin, true);
  assert.equal(principal.companyId, null);
});
