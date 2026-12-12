'use strict';

function normalizePppoeUsername(value) {
  return String(value == null ? '' : value).trim().toLowerCase();
}

/**
 * Match ACS devices only against the customer rows already scoped to one company.
 * Ambiguous usernames are deliberately excluded rather than guessed.
 */
function matchAcsDevicesToCustomers(devices, customers) {
  const customerByUsername = new Map();
  const ambiguous = new Set();

  for (const customer of Array.isArray(customers) ? customers : []) {
    const username = normalizePppoeUsername(customer && customer.pppoe_username);
    if (!username) continue;
    if (customerByUsername.has(username)) ambiguous.add(username);
    else customerByUsername.set(username, customer);
  }

  return (Array.isArray(devices) ? devices : []).flatMap(device => {
    const username = normalizePppoeUsername(device && device.pppoeUsername);
    if (!device || !device.id || !username || ambiguous.has(username)) return [];
    const customer = customerByUsername.get(username);
    return customer ? [{ device, customer }] : [];
  });
}

module.exports = { matchAcsDevicesToCustomers, normalizePppoeUsername };
