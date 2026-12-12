'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { matchAcsDevicesToCustomers } = require('../router-cloud/auto-link');

test('matches an ACS router to exactly one customer by PPPoE username', () => {
  const matches = matchAcsDevicesToCustomers(
    [{ id: 'acs-1', pppoeUsername: 'Rahim@ISP' }],
    [{ id: 10, pppoe_username: 'rahim@isp', name: 'Rahim' }]
  );
  assert.equal(matches.length, 1);
  assert.equal(matches[0].device.id, 'acs-1');
  assert.equal(matches[0].customer.id, 10);
});

test('does not match a PPPoE username that is duplicated inside the same ISP', () => {
  const matches = matchAcsDevicesToCustomers(
    [{ id: 'acs-1', pppoeUsername: 'shared-user' }],
    [
      { id: 10, pppoe_username: 'shared-user' },
      { id: 11, pppoe_username: 'SHARED-USER' }
    ]
  );
  assert.deepEqual(matches, []);
});

test('does not match devices without readable PPPoE username or customers without PPPoE ID', () => {
  const matches = matchAcsDevicesToCustomers(
    [{ id: 'acs-1', pppoeUsername: '' }, { id: 'acs-2' }],
    [{ id: 10, pppoe_username: '' }, { id: 11, pppoe_username: 'known-user' }]
  );
  assert.deepEqual(matches, []);
});

test('keeps matching scoped to the customer rows supplied for one company', () => {
  const ispA = matchAcsDevicesToCustomers(
    [{ id: 'acs-1', pppoeUsername: 'same-login' }],
    [{ id: 10, pppoe_username: 'same-login', name: 'ISP A customer' }]
  );
  const ispB = matchAcsDevicesToCustomers(
    [{ id: 'acs-1', pppoeUsername: 'same-login' }],
    [{ id: 20, pppoe_username: 'same-login', name: 'ISP B customer' }]
  );
  assert.equal(ispA[0].customer.id, 10);
  assert.equal(ispB[0].customer.id, 20);
});

test('does not auto-link when multiple ACS routers report the same PPPoE username', () => {
  const matches = matchAcsDevicesToCustomers(
    [
      { id: 'acs-1', pppoeUsername: 'shared-user' },
      { id: 'acs-2', pppoeUsername: 'SHARED-USER' }
    ],
    [{ id: 10, pppoe_username: 'shared-user' }]
  );
  assert.deepEqual(matches, []);
});
