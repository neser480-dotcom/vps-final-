'use strict';

const db = require('../../config/database');
const { createGenieAcsService, buildSetParameterValuesTask, getOnlineStatus, resolveWritableParameterPath } = require('../genieacs.service');

const acs = createGenieAcsService();

function auth(req) {
  const principal = req && req.principal || {};
  const userId = Number(principal.userId || 0);
  const companyId = Number(principal.companyId || 0);
  return {
    userId: Number.isSafeInteger(userId) && userId > 0 ? userId : 0,
    companyId: Number.isSafeInteger(companyId) && companyId > 0 ? companyId : 0,
    allowed: Number.isSafeInteger(companyId) && companyId > 0
  };
}

function fail(res, status, message, code) {
  return res.status(status).json({ success: false, code, message });
}

function parseCustomerId(value) {
  const id = Number(value);
  return Number.isSafeInteger(id) && id > 0 ? id : 0;
}

async function list(req, res) {
  try {
    const user = auth(req);
    if (!user.allowed) return fail(res, 403, 'Router management permission required.', 'FORBIDDEN');
    const companyId = user.companyId;
    if (!companyId) return fail(res, 400, 'Valid company_id is required.', 'COMPANY_REQUIRED');
    const [rows] = await db.execute(
      `SELECT d.id, d.company_id, d.customer_id, c.customer_id AS customer_code, c.name AS customer_name,
              c.phone AS customer_phone, d.genieacs_device_id, d.manufacturer, d.oui,
              d.product_class, d.model_name, d.hardware_version, d.software_version, d.serial_number, d.last_inform, d.status, d.created_at, d.updated_at
       FROM customer_router_devices d
       JOIN customers c ON c.id = d.customer_id AND c.company_id = d.company_id AND c.deleted_at IS NULL
       WHERE d.company_id = ? ORDER BY d.id DESC LIMIT 500`,
      [companyId]
    );
    let liveById = new Map();
    if (rows.length) {
      try {
        const liveDevices = await acs.listDevices({
          query: { _id: { $in: rows.map(row => row.genieacs_device_id) } },
          limit: 500
        });
        liveById = new Map(liveDevices.map(device => [device.id, device]));
      } catch (acsError) {
        // Keep the registry available during ACS outages; timestamps are then last known values.
        console.warn('[Customer Router] live ACS status unavailable:', acsError.message);
      }
    }
    const devices = rows.map(row => {
      const live = liveById.get(row.genieacs_device_id);
      return {
        ...row,
        manufacturer: live && live.manufacturer ? live.manufacturer : row.manufacturer,
        oui: live && live.oui ? live.oui : row.oui,
        product_class: live && live.productClass ? live.productClass : row.product_class,
        serial_number: live && live.serialNumber ? live.serialNumber : row.serial_number,
        model_name: live && live.modelName ? live.modelName : row.model_name,
        hardware_version: live && live.hardwareVersion ? live.hardwareVersion : row.hardware_version,
        software_version: live && live.softwareVersion ? live.softwareVersion : row.software_version,
        last_inform: live && live.lastInform ? live.lastInform : row.last_inform,
        pppoe_username: live && live.pppoeUsername ? live.pppoeUsername : null,
        acs_reachable: !!live,
        online_status: live ? live.onlineStatus : 'UNKNOWN',
        capabilities: live ? live.capabilities : {
          vendor: 'unknown', modelFamily: null, discovery: 'NOT_CURRENTLY_DISCOVERED',
          configuration: 'UNKNOWN', nativeWeb: 'UNSUPPORTED', factoryResetRecovery: 'NOT_GUARANTEED'
        }
      };
    });
    return res.json({ success: true, devices, warnings: req.routerCloudWarnings || [] });
  } catch (error) {
    console.error('[Customer Router] list failed:', error.message);
    return fail(res, 503, 'Unable to load managed routers.', 'ROUTER_LIST_FAILED');
  }
}

async function queue(req, res, action, values) {
  try {
    const user = auth(req);
    if (!user.allowed) return fail(res, 403, 'Router management permission required.', 'FORBIDDEN');
    const id = parseCustomerId(req.params.id);
    if (!id) return fail(res, 400, 'Invalid router ID.', 'INVALID_ROUTER_ID');
    const [rows] = await db.execute(
      `SELECT id, company_id, customer_id, genieacs_device_id FROM customer_router_devices
       WHERE id = ? AND company_id = ? AND status = 'enrolled' LIMIT 1`,
      [id, user.companyId]
    );
    const device = rows[0];
    if (!device) return fail(res, 404, 'Router not found or access denied.', 'ROUTER_NOT_FOUND');
    const liveDevices = await acs.listDevices({ query: { _id: device.genieacs_device_id }, limit: 1 });
    const live = liveDevices.find(item => item.id === device.genieacs_device_id);
    if (!live || getOnlineStatus(live.lastInform) !== 'ONLINE') {
      return fail(res, 409, 'Router is not currently reachable by ACS. Only recently online routers can be changed.', 'ROUTER_NOT_ONLINE');
    }
    const mappedValues = values.map(([logicalName, value]) => {
      const path = resolveWritableParameterPath(live, logicalName);
      if (!path) throw new Error('Unsupported router parameter: ' + logicalName);
      return [path, value];
    });
    const task = buildSetParameterValuesTask(mappedValues);
    const result = await acs.queueTask(device.genieacs_device_id, task);
    const taskId = result && (result._id || result.id) ? String(result._id || result.id).slice(0, 160) : null;
    await db.execute(
      'INSERT INTO customer_router_audit (company_id, customer_id, router_device_id, actor_user_id, action, task_id, result) VALUES (?, ?, ?, ?, ?, ?, ?)',
      [device.company_id, device.customer_id, device.id, user.userId || null, action, taskId, 'queued']
    );
    return res.json({ success: true, queued: true, task_id: taskId, message: 'Configuration task queued. Router must be reachable by ACS to apply it.' });
  } catch (error) {
    const status = /Unsupported router parameter|Invalid value|Provide between|Duplicate router parameter/.test(error.message) ? 400 : 503;
    console.error('[Customer Router] task queue failed:', error.message);
    return fail(res, status, status === 400 ? error.message : 'Unable to queue router task. Check ACS connectivity.', status === 400 ? 'INVALID_TASK' : 'TASK_FAILED');
  }
}

async function setPppoe(req, res) {
  const username = String(req.body && req.body.username || '').trim();
  const password = String(req.body && req.body.password || '');
  if (!username || username.length > 128 || !password || password.length > 128 || /[\r\n]/.test(username + password)) {
    return fail(res, 400, 'Valid PPPoE username and password are required.', 'INVALID_PPPOE');
  }
  return queue(req, res, 'pppoe_update', [['pppoe.username', username], ['pppoe.password', password], ['pppoe.enable', '1']]);
}

async function setWifi(req, res) {
  const ssid = String(req.body && req.body.ssid || '').trim();
  const password = String(req.body && req.body.password || '');
  if (!ssid || ssid.length > 32 || /[\r\n]/.test(ssid) || password.length < 8 || password.length > 63 || /[\r\n]/.test(password)) {
    return fail(res, 400, 'Wi-Fi SSID and an 8–63 character password are required.', 'INVALID_WIFI');
  }
  return queue(req, res, 'wifi_update', [['wifi.ssid', ssid], ['wifi.password', password]]);
}

async function refresh(req, res) {
  try {
    const user = auth(req);
    if (!user.allowed) return fail(res, 403, 'Router management permission required.', 'FORBIDDEN');
    const id = parseCustomerId(req.params.id);
    const [rows] = await db.execute(
      `SELECT id, company_id, customer_id, genieacs_device_id FROM customer_router_devices
       WHERE id = ? AND company_id = ? AND status = 'enrolled' LIMIT 1`,
      [id, user.companyId]
    );
    if (!rows.length) return fail(res, 404, 'Router not found or access denied.', 'ROUTER_NOT_FOUND');
    const result = await acs.queueTask(rows[0].genieacs_device_id, { name: 'refreshObject', objectName: '' });
    const taskId = result && (result._id || result.id) ? String(result._id || result.id).slice(0, 160) : null;
    await db.execute(
      'INSERT INTO customer_router_audit (company_id, customer_id, router_device_id, actor_user_id, action, task_id, result) VALUES (?, ?, ?, ?, ?, ?, ?)',
      [rows[0].company_id, rows[0].customer_id, rows[0].id, user.userId || null, 'refresh', taskId, 'queued']
    );
    return res.json({ success: true, queued: true, task_id: taskId });
  } catch (error) {
    console.error('[Customer Router] refresh failed:', error.message);
    return fail(res, 503, 'Unable to request router refresh.', 'REFRESH_FAILED');
  }
}

async function history(req, res) {
  try {
    const user = auth(req);
    if (!user.allowed) return fail(res, 403, 'Router management permission required.', 'FORBIDDEN');
    const id = parseCustomerId(req.params.id);
    const [rows] = await db.execute(
      `SELECT a.id, a.action, a.task_id, a.result, a.created_at
       FROM customer_router_audit a JOIN customer_router_devices d ON d.id = a.router_device_id
       WHERE d.id = ? AND d.company_id = ?
       ORDER BY a.id DESC LIMIT 100`,
      [id, user.companyId]
    );
    return res.json({ success: true, history: rows });
  } catch (error) {
    console.error('[Customer Router] history failed:', error.message);
    return fail(res, 503, 'Unable to load router history.', 'HISTORY_FAILED');
  }
}

module.exports = { history, list, refresh, setPppoe, setWifi };
