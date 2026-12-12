'use strict';

function normalizePppoeUsername(value) {
  return String(value == null ? '' : value).trim().toLowerCase();
}

/**
 * Match ACS devices only against the customer rows already scoped to one company.
 * Ambiguous usernames or duplicate device identities are excluded rather than guessed.
 */
function matchAcsDevicesToCustomers(devices, customers) {
  const customerByUsername = new Map();
  const ambiguousCustomers = new Set();
  const devicesByUsername = new Map();

  for (const customer of Array.isArray(customers) ? customers : []) {
    const username = normalizePppoeUsername(customer && customer.pppoe_username);
    if (!username) continue;
    if (customerByUsername.has(username)) ambiguousCustomers.add(username);
    else customerByUsername.set(username, customer);
  }

  for (const device of Array.isArray(devices) ? devices : []) {
    const username = normalizePppoeUsername(device && device.pppoeUsername);
    if (!device || !device.id || !username) continue;
    devicesByUsername.set(username, (devicesByUsername.get(username) || 0) + 1);
  }

  return (Array.isArray(devices) ? devices : []).flatMap(device => {
    const username = normalizePppoeUsername(device && device.pppoeUsername);
    if (!device || !device.id || !username ||
        ambiguousCustomers.has(username) || devicesByUsername.get(username) !== 1) return [];
    const customer = customerByUsername.get(username);
    return customer ? [{ device, customer }] : [];
  });
}

module.exports = { matchAcsDevicesToCustomers, normalizePppoeUsername };
