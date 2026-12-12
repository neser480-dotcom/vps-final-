'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { buildSetParameterValuesTask, createGenieAcsService, getConfig, normalizeDevice, classifyRouterCapabilities } = require('../services/router-management/genieacs.service');
const env = { GENIEACS_NBI_URL: 'http://127.0.0.1:7557', GENIEACS_NBI_TIMEOUT_MS: '8000' };

test('normalizes device identity reported by TR-069', () => {
  const d = normalizeDevice({ _id: 'oui-model-sn', _deviceId: { _Manufacturer: 'TP-Link', _OUI: '001A2B', _ProductClass: 'Archer C6', _SerialNumber: 'SN1' }, _tags: ['company-33'] });
  assert.equal(d.manufacturer, 'TP-Link');
  assert.equal(d.productClass, 'Archer C6');
  assert.equal(d.serialNumber, 'SN1');
  assert.equal(d.hardwareVersion, '');
  assert.equal(d.softwareVersion, '');
  assert.deepEqual(d.tags, ['company-33']);
});

test('reads TR-181 identity parameters when deviceId metadata is absent', () => {
  const d = normalizeDevice({ _id: 'dev', Device: { DeviceInfo: { Manufacturer: { _value: 'Netis' }, ProductClass: { _value: 'WF2419' } } } });
  assert.equal(d.manufacturer, 'Netis');
  assert.equal(d.productClass, 'WF2419');
});

test('allows bounded PPPoE and Wi-Fi parameter writes', () => {
  const task = buildSetParameterValuesTask([
    ['InternetGatewayDevice.WANDevice.1.WANConnectionDevice.1.WANPPPConnection.1.Username', 'isp-user'],
    ['InternetGatewayDevice.WANDevice.1.WANConnectionDevice.1.WANPPPConnection.1.Password', 'secret'],
    ['Device.WiFi.SSID.1.SSID', 'Home-WiFi']
  ]);
  assert.equal(task.parameterValues.length, 3);
  assert.equal(task.parameterValues[2][2], 'xsd:string');
});

test('rejects unsupported paths, duplicates and oversized values', () => {
  assert.throws(() => buildSetParameterValuesTask([['System.X', 'bad']]), /Unsupported/);
  assert.throws(() => buildSetParameterValuesTask([['Device.WiFi.SSID.1.SSID', 'a'], ['Device.WiFi.SSID.1.SSID', 'b']]), /Duplicate/);
  assert.throws(() => buildSetParameterValuesTask([['Device.WiFi.SSID.1.SSID', 'x'.repeat(257)]]), /Invalid value/);
});

test('keeps NBI local by default and requires HTTPS for remote NBI', () => {
  assert.equal(getConfig({}).baseUrl, 'http://127.0.0.1:7557');
  assert.throws(() => getConfig({ GENIEACS_NBI_URL: 'http://acs.example.com' }), /requires HTTPS/);
  assert.equal(getConfig({ GENIEACS_NBI_URL: 'https://acs.example.com', GENIEACS_NBI_ALLOW_REMOTE: 'true' }).baseUrl, 'https://acs.example.com');
  assert.throws(() => getConfig({ GENIEACS_NBI_TIMEOUT_MS: '10' }), /between 1000 and 60000/);
});

test('lists and normalizes devices using the NBI API', async () => {
  let url;
  const service = createGenieAcsService({ env, fetchImpl: async requestUrl => {
    url = requestUrl;
    return { ok: true, status: 200, text: async () => JSON.stringify([{ _id: 'dev1', _deviceId: { _Manufacturer: 'D-Link' } }]) };
  }});
  const devices = await service.listDevices({ limit: 10 });
  assert.equal(devices[0].manufacturer, 'D-Link');
  assert.match(url, /127\.0\.0\.1:7557\/devices\//);
});

test('supports bounded NBI pagination for ACS inventories over 500 devices', async () => {
  let requested;
  const service = createGenieAcsService({ env, fetchImpl: async requestUrl => {
    requested = new URL(requestUrl);
    return { ok: true, status: 200, text: async () => '[]' };
  }});
  await service.listDevices({ limit: 500, skip: 500 });
  assert.equal(requested.searchParams.get('limit'), '500');
  assert.equal(requested.searchParams.get('skip'), '500');
  await assert.rejects(service.listDevices({ limit: 10, skip: -1 }), /offset/i);
});

test('queues validated tasks with encoded device IDs', async () => {
  let captured;
  const service = createGenieAcsService({ env, fetchImpl: async (url, options) => {
    captured = { url, options };
    return { ok: true, status: 200, text: async () => '{"_id":"task1"}' };
  }});
  const result = await service.queueTask('oui/model serial', { name: 'setParameterValues', parameterValues: [['Device.WiFi.SSID.1.SSID', 'ISP-WiFi']] });
  assert.equal(result._id, 'task1');
  assert.match(captured.url, /oui%2Fmodel%20serial\/tasks\?connection_request$/);
  assert.equal(captured.options.method, 'POST');
});

test('rejects arbitrary GenieACS task names before network access', async () => {
  const service = createGenieAcsService({ env, fetchImpl: async () => { throw new Error('unexpected network call'); } });
  await assert.rejects(service.queueTask('dev1', { name: 'factoryReset' }), /Unsupported GenieACS task/);
});

test('detects Tenda F6 automatically without claiming unsupported native web access', () => {
  const result = classifyRouterCapabilities({ manufacturer: 'Tenda', productClass: 'F6', lastInform: '2026-12-12T04:00:00.000Z' });
  assert.equal(result.vendor, 'tenda');
  assert.equal(result.modelFamily, 'F6');
  assert.equal(result.discovery, 'ACS_IDENTIFIED');
  assert.equal(result.configuration, 'PARAMETER_MAP_UNVERIFIED');
  assert.equal(result.nativeWeb, 'UNSUPPORTED');
  assert.equal(result.factoryResetRecovery, 'NOT_GUARANTEED');
});

test('does not infer a model from manufacturer alone', () => {
  const result = classifyRouterCapabilities({ manufacturer: 'TP-Link', productClass: '' });
  assert.equal(result.modelFamily, null);
  assert.equal(result.configuration, 'UNKNOWN');
});

test('normalizes capability classification with discovered ACS identity', () => {
  const result = normalizeDevice({ _id: 'tenda-f6-sn', _deviceId: { _Manufacturer: 'Tenda', _ProductClass: 'F6' }, _lastInform: '2026-12-12T04:00:00.000Z' });
  assert.equal(result.capabilities.nativeWeb, 'UNSUPPORTED');
  assert.equal(result.capabilities.modelFamily, 'F6');
});

test('normalizes model name, hardware and software versions from TR-098 and TR-181', () => {
  const d = normalizeDevice({
    _deviceId: { _Manufacturer: 'Tenda', _ProductClass: 'F6' },
    Device: { DeviceInfo: {
      ModelName: { _value: 'F6' }, HardwareVersion: { _value: 'V4.0' }, SoftwareVersion: { _value: 'V12.01.01.XX' }
    } }
  });
  assert.equal(d.modelName, 'F6');
  assert.equal(d.hardwareVersion, 'V4.0');
  assert.equal(d.softwareVersion, 'V12.01.01.XX');
});

test('requests standard GenieACS DeviceID and firmware identity projection', async () => {
  let url;
  const service = createGenieAcsService({ env, fetchImpl: async requestUrl => {
    url = new URL(requestUrl);
    return { ok: true, status: 200, text: async () => '[]' };
  }});
  await service.listDevices();
  const projection = url.searchParams.get('projection').split(',');
  for (const path of ['DeviceID.Manufacturer', 'DeviceID.ProductClass', 'DeviceID.SerialNumber',
    'Device.DeviceInfo.ModelName', 'Device.DeviceInfo.HardwareVersion', 'Device.DeviceInfo.SoftwareVersion',
    'InternetGatewayDevice.DeviceInfo.ModelName', 'InternetGatewayDevice.DeviceInfo.HardwareVersion',
    'InternetGatewayDevice.DeviceInfo.SoftwareVersion']) assert.ok(projection.includes(path), path);
});

test('does not claim ACS write support merely from identifying a Tenda F6', () => {
  const result = classifyRouterCapabilities({ manufacturer: 'Tenda', productClass: 'F6', lastInform: '2026-12-12T04:00:00.000Z' });
  assert.equal(result.modelFamily, 'F6');
  assert.equal(result.configuration, 'PARAMETER_MAP_UNVERIFIED');
  assert.equal(result.nativeWeb, 'UNSUPPORTED');
});

test('reads GenieACS virtual DeviceID fields and keeps firmware fields blank when absent', () => {
  const d = normalizeDevice({
    _id: 'virtual-device-id',
    DeviceID: {
      Manufacturer: { _value: 'D-Link' },
      OUI: { _value: 'AABBCC' },
      ProductClass: { _value: 'DIR-825' },
      SerialNumber: { _value: 'DL-SN' }
    }
  });
  assert.equal(d.manufacturer, 'D-Link');
  assert.equal(d.oui, 'AABBCC');
  assert.equal(d.productClass, 'DIR-825');
  assert.equal(d.serialNumber, 'DL-SN');
  assert.equal(d.hardwareVersion, '');
  assert.equal(d.softwareVersion, '');
});

test('detects ACS online status only for recent inform timestamps', () => {
  const { getOnlineStatus } = require('../services/router-management/genieacs.service');
  const now = Date.parse('2026-12-12T05:00:00.000Z');
  assert.equal(getOnlineStatus('2026-12-12T04:55:01.000Z', now), 'ONLINE');
  assert.equal(getOnlineStatus('2026-12-12T04:49:59.000Z', now), 'OFFLINE');
  assert.equal(getOnlineStatus(null, now), 'UNKNOWN');
  assert.equal(getOnlineStatus('not-a-date', now), 'UNKNOWN');
});

test('resolves PPPoE and Wi-Fi parameter paths from the router data model', () => {
  const { resolveWritableParameterPath } = require('../services/router-management/genieacs.service');
  const tr181 = {
    Device: { PPP: { Interface: { 1: { Username: {}, Password: {}, Enable: {} } } },
      WiFi: { SSID: { 1: { SSID: {} } }, AccessPoint: { 1: { Security: { KeyPassphrase: {} } } } } }
  };
  assert.equal(resolveWritableParameterPath(tr181, 'pppoe.username'), 'Device.PPP.Interface.1.Username');
  assert.equal(resolveWritableParameterPath(tr181, 'wifi.password'), 'Device.WiFi.AccessPoint.1.Security.KeyPassphrase');
  const tr098 = {
    InternetGatewayDevice: {
      WANDevice: { 1: { WANConnectionDevice: { 1: { WANPPPConnection: { 1: { Username: {}, Password: {}, Enable: {} } } } } } },
      LANDevice: { 1: { WLANConfiguration: { 1: { SSID: {}, PreSharedKey: { 1: { PreSharedKey: {} } } } } } }
    }
  };
  assert.equal(resolveWritableParameterPath(tr098, 'pppoe.username'), 'InternetGatewayDevice.WANDevice.1.WANConnectionDevice.1.WANPPPConnection.1.Username');
  assert.equal(resolveWritableParameterPath(tr098, 'wifi.password'), 'InternetGatewayDevice.LANDevice.1.WLANConfiguration.1.PreSharedKey.1.PreSharedKey');
  assert.equal(resolveWritableParameterPath({}, 'pppoe.username'), null);
});

test('reads PPPoE username from dynamic TR-181 and TR-098 interface indexes', () => {
  const tr181 = normalizeDevice({
    _id: 'router-tr181',
    Device: { PPP: { Interface: {
      1: { Username: { _value: '' } },
      2: { Username: { _value: 'isp-customer-181' } }
    } } }
  });
  assert.equal(tr181.pppoeUsername, 'isp-customer-181');

  const tr098 = normalizeDevice({
    _id: 'router-tr098',
    InternetGatewayDevice: { WANDevice: { 1: { WANConnectionDevice: {
      1: { WANPPPConnection: { 1: { Username: { _value: 'isp-customer-098' } } } }
    } } } }
  });
  assert.equal(tr098.pppoeUsername, 'isp-customer-098');
});

test('keeps detected writable paths available after ACS device normalization', () => {
  const { resolveWritableParameterPath } = require('../services/router-management/genieacs.service');
  const device = normalizeDevice({
    _id: 'router-1',
    _lastInform: '2026-12-12T04:59:00.000Z',
    Device: {
      PPP: { Interface: { 2: { Username: { _value: 'isp-user' }, Password: {}, Enable: {} } } },
      WiFi: {
        SSID: { 1: { SSID: { _value: 'Home' } } },
        AccessPoint: { 1: { Security: { KeyPassphrase: {} } } }
      }
    }
  });
  assert.equal(resolveWritableParameterPath(device, 'pppoe.username'), 'Device.PPP.Interface.2.Username');
  assert.equal(resolveWritableParameterPath(device, 'wifi.ssid'), 'Device.WiFi.SSID.1.SSID');
});


test('identifies supported TP-Link model families from the reported product class', () => {
  const cases = [
    ['Archer C6(EU)', 'Archer C6'],
    ['Archer C64', 'Archer C64'],
    ['Archer C24', 'Archer C24'],
    ['TL-WR840N', 'TL-WR840N'],
    ['TL-WR841N', 'TL-WR841N']
  ];
  for (const [productClass, expected] of cases) {
    const result = classifyRouterCapabilities({ manufacturer: 'TP-Link', productClass });
    assert.equal(result.vendor, 'tp-link');
    assert.equal(result.modelFamily, expected, productClass);
    assert.equal(result.configuration, 'PARAMETER_MAP_UNVERIFIED');
  }
});

test('uses TR-181 model name when product class is generic and preserves reported firmware versions', () => {
  const d = normalizeDevice({
    _deviceId: { _Manufacturer: 'TP-Link', _ProductClass: 'Wireless Router' },
    Device: { DeviceInfo: {
      ModelName: { _value: 'Archer C64' },
      HardwareVersion: { _value: 'V1.20' },
      SoftwareVersion: { _value: '1.1.1 Build 20250101' }
    } }
  });
  assert.equal(d.capabilities.modelFamily, 'Archer C64');
  assert.equal(d.hardwareVersion, 'V1.20');
  assert.equal(d.softwareVersion, '1.1.1 Build 20250101');
});

test('does not infer TP-Link model family from a partial or unrelated model string', () => {
  assert.equal(classifyRouterCapabilities({ manufacturer: 'TP-Link', productClass: 'Archer C' }).modelFamily, null);
  assert.equal(classifyRouterCapabilities({ manufacturer: 'TP-Link', productClass: 'C64 extender' }).modelFamily, null);
});
