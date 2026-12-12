'use strict';

const DEFAULT_NBI_URL = 'http://127.0.0.1:7557';
const TASKS = new Set(['getParameterValues', 'refreshObject', 'setParameterValues']);
const ONLINE_WINDOW_MS = 10 * 60 * 1000;
const LOGICAL_PARAMETER_PATHS = {
  'pppoe.username': ['Device.PPP.Interface.*.Username', 'InternetGatewayDevice.WANDevice.*.WANConnectionDevice.*.WANPPPConnection.*.Username'],
  'pppoe.password': ['Device.PPP.Interface.*.Password', 'InternetGatewayDevice.WANDevice.*.WANConnectionDevice.*.WANPPPConnection.*.Password'],
  'pppoe.enable': ['Device.PPP.Interface.*.Enable', 'InternetGatewayDevice.WANDevice.*.WANConnectionDevice.*.WANPPPConnection.*.Enable'],
  'wifi.ssid': ['Device.WiFi.SSID.*.SSID', 'InternetGatewayDevice.LANDevice.*.WLANConfiguration.*.SSID'],
  'wifi.password': ['Device.WiFi.AccessPoint.*.Security.KeyPassphrase', 'InternetGatewayDevice.LANDevice.*.WLANConfiguration.*.PreSharedKey.*.PreSharedKey']
};
const WRITABLE_PATHS = [
  /^Device\.PPP\.Interface\.\d+\.(?:Enable|Username|Password)$/,
  /^InternetGatewayDevice\.WANDevice\.\d+\.WANConnectionDevice\.\d+\.WANPPPConnection\.\d+\.(?:Enable|Username|Password)$/,
  /^Device\.WiFi\.SSID\.\d+\.SSID$/,
  /^Device\.WiFi\.AccessPoint\.\d+\.Security\.KeyPassphrase$/,
  /^InternetGatewayDevice\.LANDevice\.\d+\.WLANConfiguration\.\d+\.SSID$/,
  /^InternetGatewayDevice\.LANDevice\.\d+\.WLANConfiguration\.\d+\.PreSharedKey\.\d+\.PreSharedKey$/
];

function getConfig(env = process.env) {
  const baseUrl = String(env.GENIEACS_NBI_URL || DEFAULT_NBI_URL).trim();
  const timeoutMs = Number(env.GENIEACS_NBI_TIMEOUT_MS || 8000);
  if (!Number.isInteger(timeoutMs) || timeoutMs < 1000 || timeoutMs > 60000) {
    throw new Error('GENIEACS_NBI_TIMEOUT_MS must be between 1000 and 60000.');
  }
  let url;
  try { url = new URL(baseUrl); } catch { throw new Error('GENIEACS_NBI_URL must be a valid URL.'); }
  if (!['http:', 'https:'].includes(url.protocol)) throw new Error('GENIEACS_NBI_URL must use HTTP or HTTPS.');
  if (url.username || url.password) throw new Error('Do not put credentials in GENIEACS_NBI_URL.');
  const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname.toLowerCase());
  if (!loopback && !(env.GENIEACS_NBI_ALLOW_REMOTE === 'true' && url.protocol === 'https:')) {
    throw new Error('Remote GenieACS NBI requires HTTPS and GENIEACS_NBI_ALLOW_REMOTE=true.');
  }
  return { baseUrl: url.toString().replace(/\/$/, ''), timeoutMs };
}

function classifyRouterCapabilities({
  manufacturer = '',
  productClass = '',
  modelName = '',
  lastInform = null,
  tunnelReady = false
} = {}) {
  const vendorText = String(manufacturer).trim().toLowerCase();
  const productText = String(productClass).trim();
  const modelNameText = String(modelName).trim();
  const modelText = [productText, modelNameText].filter(Boolean).join(' ').toLowerCase();
  const vendor = /tenda/.test(vendorText) ? 'tenda'
    : /tp[\s-]?link/.test(vendorText) ? 'tp-link'
      : /netis/.test(vendorText) ? 'netis'
        : /d[\s-]?link/.test(vendorText) ? 'd-link' : 'unknown';
  let modelFamily = null;
  if (vendor === 'tenda' && /(^|[^a-z0-9])f6([^a-z0-9]|$)/i.test(modelText)) {
    modelFamily = 'F6';
  } else if (vendor === 'tp-link') {
    const tpLinkModels = [
      [/\barcher[\s_-]*c6\b/i, 'Archer C6'],
      [/\barcher[\s_-]*c64\b/i, 'Archer C64'],
      [/\barcher[\s_-]*c24\b/i, 'Archer C24'],
      [/\btl[\s_-]*wr[\s_-]*840n\b/i, 'TL-WR840N'],
      [/\btl[\s_-]*wr[\s_-]*841n\b/i, 'TL-WR841N']
    ];
    const match = tpLinkModels.find(([pattern]) => pattern.test(modelText));
    if (match) modelFamily = match[1];
  }
  const identified = vendor !== 'unknown' && Boolean(productText || modelNameText);
  return {
    vendor,
    modelFamily,
    discovery: lastInform ? 'ACS_IDENTIFIED' : identified ? 'IDENTITY_REPORTED' : 'IDENTITY_INCOMPLETE',
    configuration: identified ? 'PARAMETER_MAP_UNVERIFIED' : 'UNKNOWN',
    nativeWeb: tunnelReady ? 'NATIVE_WEB_READY' : 'UNSUPPORTED',
    factoryResetRecovery: 'NOT_GUARANTEED'
  };
}

function getOnlineStatus(lastInform, now = Date.now()) {
  if (!lastInform) return 'UNKNOWN';
  const timestamp = Date.parse(lastInform);
  if (!Number.isFinite(timestamp) || timestamp > now + 60000) return 'UNKNOWN';
  return now - timestamp <= ONLINE_WINDOW_MS ? 'ONLINE' : 'OFFLINE';
}

function resolveWritableParameterPath(device, logicalName) {
  if (device && device.writableParameterPaths && Object.prototype.hasOwnProperty.call(device.writableParameterPaths, logicalName)) {
    return device.writableParameterPaths[logicalName] || null;
  }
  const candidates = LOGICAL_PARAMETER_PATHS[logicalName];
  if (!candidates) return null;
  for (const template of candidates) {
    const segments = template.split('.');
    const walk = (node, index, resolved) => {
      if (node === undefined || node === null) return null;
      if (index === segments.length) return resolved.join('.');
      const segment = segments[index];
      if (segment === '*') {
        for (const key of Object.keys(node).filter(key => /^\d+$/.test(key)).sort((a, b) => Number(a) - Number(b))) {
          const found = walk(node[key], index + 1, [...resolved, key]);
          if (found) return found;
        }
        return null;
      }
      return walk(node[segment], index + 1, [...resolved, segment]);
    };
    const found = walk(device, 0, []);
    if (found) return found;
  }
  return null;
}

function readParameterValue(device, templates) {
  for (const template of templates) {
    const segments = template.split('.');
    const walk = (node, index) => {
      if (node === undefined || node === null) return undefined;
      if (index === segments.length) {
        const value = node && typeof node === 'object' && Object.prototype.hasOwnProperty.call(node, '_value')
          ? node._value : node;
        return typeof value === 'string' || typeof value === 'number' ? String(value).trim() : undefined;
      }
      const segment = segments[index];
      if (segment === '*') {
        for (const key of Object.keys(node).filter(key => /^\\d+$/.test(key)).sort((a, b) => Number(a) - Number(b))) {
          const found = walk(node[key], index + 1);
          if (found) return found;
        }
        return undefined;
      }
      return walk(node[segment], index + 1);
    };
    const found = walk(device, 0);
    if (found) return found;
  }
  return '';
}

function normalizeDevice(device) {
  const deviceId = device && device._deviceId || {};
  const read = path => path.split('.').reduce((node, key) => node && node[key], device);
  const value = path => {
    const found = read(path);
    return found && typeof found === 'object' && '_value' in found ? found._value : found;
  };
  const first = (...items) => items.find(item => item !== undefined && item !== null && String(item).trim() !== '') ?? '';
  const normalized = {
    id: String(device && device._id || '').trim(),
    manufacturer: String(first(deviceId._Manufacturer, value('DeviceID.Manufacturer'), value('InternetGatewayDevice.DeviceInfo.Manufacturer'), value('Device.DeviceInfo.Manufacturer'), '')).trim(),
    oui: String(first(deviceId._OUI, value('DeviceID.OUI'), value('InternetGatewayDevice.DeviceInfo.ManufacturerOUI'), value('Device.DeviceInfo.ManufacturerOUI'), '')).trim(),
    productClass: String(first(deviceId._ProductClass, value('DeviceID.ProductClass'), value('InternetGatewayDevice.DeviceInfo.ProductClass'), value('Device.DeviceInfo.ProductClass'), '')).trim(),
    serialNumber: String(first(deviceId._SerialNumber, value('DeviceID.SerialNumber'), value('InternetGatewayDevice.DeviceInfo.SerialNumber'), value('Device.DeviceInfo.SerialNumber'), '')).trim(),
    modelName: String(first(value('InternetGatewayDevice.DeviceInfo.ModelName'), value('Device.DeviceInfo.ModelName'), '')).trim(),
    hardwareVersion: String(first(value('InternetGatewayDevice.DeviceInfo.HardwareVersion'), value('Device.DeviceInfo.HardwareVersion'), '')).trim(),
    softwareVersion: String(first(value('InternetGatewayDevice.DeviceInfo.SoftwareVersion'), value('Device.DeviceInfo.SoftwareVersion'), '')).trim(),
    lastInform: device && device._lastInform || null,
    pppoeUsername: readParameterValue(device, LOGICAL_PARAMETER_PATHS['pppoe.username']),
    tags: Array.isArray(device && device._tags) ? device._tags : []
  };
  normalized.onlineStatus = getOnlineStatus(normalized.lastInform);
  normalized.writableParameterPaths = Object.fromEntries(
    Object.keys(LOGICAL_PARAMETER_PATHS).map(name => [name, resolveWritableParameterPath(device, name)])
  );
  normalized.capabilities = classifyRouterCapabilities({
    ...normalized,
    modelName: normalized.modelName
  });
  return normalized;
}

function buildSetParameterValuesTask(values) {
  if (!Array.isArray(values) || values.length < 1 || values.length > 32) throw new Error('Provide between 1 and 32 parameter values.');
  const seen = new Set();
  const parameterValues = values.map(entry => {
    if (!Array.isArray(entry) || entry.length < 2) throw new Error('Each parameter must contain a path and value.');
    const path = String(entry[0] || '').trim();
    if (!WRITABLE_PATHS.some(pattern => pattern.test(path))) throw new Error('Unsupported router parameter: ' + (path || '(empty)'));
    if (seen.has(path)) throw new Error('Duplicate router parameter: ' + path);
    seen.add(path);
    if (entry[1] === undefined || entry[1] === null || typeof entry[1] === 'object') throw new Error('Invalid value for router parameter: ' + path);
    const value = String(entry[1]);
    if (value.length > 256 || /[\u0000\r\n]/.test(value)) throw new Error('Invalid value for router parameter: ' + path);
    return [path, value, 'xsd:string'];
  });
  return { name: 'setParameterValues', parameterValues };
}

function createGenieAcsService({ fetchImpl = globalThis.fetch, env = process.env } = {}) {
  if (typeof fetchImpl !== 'function') throw new Error('A Fetch API implementation is required.');
  async function request(path, options = {}) {
    const config = getConfig(env);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), config.timeoutMs);
    try {
      const response = await fetchImpl(config.baseUrl + path, {
        ...options,
        headers: { Accept: 'application/json', ...(options.headers || {}) },
        signal: controller.signal
      });
      const body = await response.text();
      if (!response.ok) {
        const error = new Error('GenieACS NBI returned HTTP ' + response.status + '.');
        error.status = response.status;
        throw error;
      }
      if (!body) return null;
      try { return JSON.parse(body); } catch { throw new Error('GenieACS NBI returned invalid JSON.'); }
    } catch (error) {
      if (error.name === 'AbortError') throw new Error('GenieACS NBI request timed out.');
      throw error;
    } finally { clearTimeout(timer); }
  }
  return {
    async listDevices({ query = {}, limit = 100, skip = 0 } = {}) {
      if (!Number.isInteger(limit) || limit < 1 || limit > 500) throw new Error('Device limit must be between 1 and 500.');
      if (!Number.isSafeInteger(skip) || skip < 0 || skip > 10000000) throw new Error('Device offset must be a non-negative safe integer.');
      const params = new URLSearchParams({
        query: JSON.stringify(query),
        limit: String(limit),
        skip: String(skip),
        projection: [
          '_id', '_deviceId', '_lastInform', '_tags',
          'DeviceID.Manufacturer', 'DeviceID.OUI', 'DeviceID.ProductClass', 'DeviceID.SerialNumber',
          'Device.DeviceInfo.ModelName', 'Device.DeviceInfo.HardwareVersion', 'Device.DeviceInfo.SoftwareVersion',
          'InternetGatewayDevice.DeviceInfo.ModelName', 'InternetGatewayDevice.DeviceInfo.HardwareVersion',
          'InternetGatewayDevice.DeviceInfo.SoftwareVersion',
          'Device.PPP.Interface', 'Device.PPP.Interface.1.Username', 'Device.PPP.Interface.1.Password', 'Device.PPP.Interface.1.Enable',
          'InternetGatewayDevice.WANDevice', 'InternetGatewayDevice.LANDevice',
          'InternetGatewayDevice.WANDevice.1.WANConnectionDevice.1.WANPPPConnection.1.Username',
          'InternetGatewayDevice.WANDevice.1.WANConnectionDevice.1.WANPPPConnection.1.Password',
          'InternetGatewayDevice.WANDevice.1.WANConnectionDevice.1.WANPPPConnection.1.Enable',
          'Device.WiFi.SSID', 'Device.WiFi.AccessPoint', 'Device.WiFi.SSID.1.SSID', 'Device.WiFi.AccessPoint.1.Security.KeyPassphrase',
          'InternetGatewayDevice.LANDevice.1.WLANConfiguration.1.SSID',
          'InternetGatewayDevice.LANDevice.1.WLANConfiguration.1.PreSharedKey.1.PreSharedKey'
        ].join(',')
      });
      const rows = await request('/devices/?' + params.toString());
      if (!Array.isArray(rows)) throw new Error('GenieACS returned an invalid device list.');
      return rows.slice(0, limit).map(normalizeDevice);
    },
    async queueTask(deviceId, task, { connectionRequest = true } = {}) {
      const id = String(deviceId || '').trim();
      if (!id || id.length > 512) throw new Error('A valid GenieACS device ID is required.');
      if (!task || !TASKS.has(task.name)) throw new Error('Unsupported GenieACS task.');
      if (task.name === 'setParameterValues') task = buildSetParameterValuesTask(task.parameterValues);
      if (task.name === 'getParameterValues') {
        if (!Array.isArray(task.parameterNames) || task.parameterNames.length < 1 || task.parameterNames.length > 64 ||
            task.parameterNames.some(name => typeof name !== 'string' || !name.trim() || name.length > 256)) {
          throw new Error('Provide 1 to 64 valid parameter names.');
        }
      }
      return request('/devices/' + encodeURIComponent(id) + '/tasks' + (connectionRequest ? '?connection_request' : ''), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(task)
      });
    }
  };
}

module.exports = { buildSetParameterValuesTask, classifyRouterCapabilities, createGenieAcsService, getConfig, getOnlineStatus, normalizeDevice, readParameterValue, resolveWritableParameterPath };
