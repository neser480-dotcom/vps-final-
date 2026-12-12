'use strict';

const ALLOWED_ROLES = new Set([
  'admin', 'manager', 'collector', 'staff', 'employee', 'reseller'
]);
const ADMIN_ROLES = new Set(['admin', 'companyadmin', 'owner']);

function normalizeRole(role) {
  return String(role || '').trim().toLowerCase().replace(/[\\s_-]+/g, '');
}

function isAllowedRole(role) {
  return ALLOWED_ROLES.has(normalizeRole(role));
}

function isAdminRole(role) {
  return ADMIN_ROLES.has(normalizeRole(role));
}

function buildPrincipal(user) {
  if (!user || String(user.status || '').toLowerCase() !== 'active') {
    throw new Error('Active user account is required.');
  }
  const userId = Number(user.id);
  if (!Number.isSafeInteger(userId) || userId <= 0) {
    throw new Error('Valid user ID is required.');
  }
  const role = normalizeRole(user.role);
  if (!ALLOWED_ROLES.has(role)) throw new Error('User role is not allowed.');
  const companyId = Number(user.company_id || 0);
  if (!Number.isSafeInteger(companyId) || companyId <= 0) {
    throw new Error('A valid company is required for this account.');
  }
  return {
    userId,
    username: String(user.username || ''),
    role: String(user.role || ''),
    companyId,
    displayName: String(user.fullname || user.username || 'User')
  };
}

module.exports = { normalizeRole, isAllowedRole, isAdminRole, buildPrincipal };
