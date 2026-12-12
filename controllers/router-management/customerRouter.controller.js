'use strict';

const db = require('../../config/database');
const { createGenieAcsService, buildSetParameterValuesTask, getOnlineStatus, resolveWritableParameterPath } = require('../../services/router-management/genieacs.service');

const acs = createGenieAcsService();
const ROLE_ADMIN = new Set(['superadmin', 'admin', 'companyadmin', 'owner', 'manager']);

function auth(req) {
  const session = req.session || {};
  const webUser = req.user || {};
  const mobile = req.auth || {};
  const rawRole = mobile.role || webUser.role || session.role || '';
  const role = String(rawRole).trim().toLowerCase().replace(/[\s_-]+/g, '');
  const mobileAdmin = mobile.type === 'admin';
  const userId = Number(mobile.userId || webUser.id || webUser.user_id || session.user_id || 0);
  const companyId = Number(mobile.companyId || webUser.company_id || session.company_id || 0);
  return {
    userId,
    companyId,
    isSuperAdmin: role === 'superadmin' || mobile.isSuperAdmin === true,
    allowed: mobileAdmin || ROLE_ADMIN.has(role)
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
    const companyId = user.isSuperAdmin ? parseCustomerId(req.query.company_id) : user.companyId;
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
        acs_reachable: !!live,
        online_status: live ? live.onlineStatus : 'UNKNOWN',
        capabilities: live ? live.capabilities : {
          vendor: 'unknown', modelFamily: null, discovery: 'NOT_CURRENTLY_DISCOVERED',
          configuration: 'UNKNOWN', nativeWeb: 'UNSUPPORTED', factoryResetRecovery: 'NOT_GUARANTEED'
        }
      };
    });
    return res.json({ success: true, devices });
  } catch (error) {
    console.error('[Customer Router] list failed:', error.message);
    return fail(res, 503, 'Unable to load managed routers.', 'ROUTER_LIST_FAILED');
  }
}

async function searchCustomers(req, res) {
  try {
    const user = auth(req);
    if (!user.allowed) return fail(res, 403, 'Router management permission required.', 'FORBIDDEN');
    const companyId = user.isSuperAdmin ? parseCustomerId(req.query.company_id) : user.companyId;
    if (!companyId) return fail(res, 400, 'Valid company_id is required.', 'COMPANY_REQUIRED');
    const q = String(req.query.q || '').trim().slice(0, 80);
    if (q.length < 2) return res.json({ success: true, customers: [] });
    const like = '%' + q.replace(/[\\%_]/g, '\\$&') + '%';
    const [rows] = await db.execute(
      `SELECT id, customer_id, name, phone, pppoe_username
       FROM customers
       WHERE company_id = ? AND deleted_at IS NULL
         AND (name LIKE ? OR phone LIKE ? OR customer_id LIKE ? OR pppoe_username LIKE ?)
       ORDER BY name ASC LIMIT 30`,
      [companyId, like, like, like, like]
    );
    return res.json({ success: true, customers: rows });
  } catch (error) {
    console.error('[Customer Router] customer search failed:', error.message);
    return fail(res, 503, 'Unable to search customers.', 'CUSTOMER_SEARCH_FAILED');
  }
}

async function discover(req, res) {
  try {
    const user = auth(req);
    if (!user.allowed || !user.isSuperAdmin) return fail(res, 403, 'Only Super Admin can discover unassigned ACS devices. Enroll them to a company before tenant access.', 'SUPER_ADMIN_REQUIRED');
    const devices = await acs.listDevices({ limit: 500 });
    return res.json({ success: true, devices: devices.map(({ id, manufacturer, oui, productClass, modelName, hardwareVersion, softwareVersion, serialNumber, lastInform, capabilities }) => ({
      id, manufacturer, oui, product_class: productClass, model_name: modelName,
      hardware_version: hardwareVersion, software_version: softwareVersion,
      serial_number: serialNumber, last_inform: lastInform, capabilities
    })) });
  } catch (error) {
    console.error('[Customer Router] ACS discovery failed:', error.message);
    return fail(res, 503, 'ACS server unavailable. Check that the private GenieACS NBI is running.', 'ACS_UNAVAILABLE');
  }
}

async function enroll(req, res) {
  try {
    const user = auth(req);
    if (!user.allowed || !user.isSuperAdmin) return fail(res, 403, 'Only Super Admin can enroll an unassigned ACS device. This prevents cross-company device claims.', 'SUPER_ADMIN_REQUIRED');
    const customerId = parseCustomerId(req.body && req.body.customer_id);
    const deviceId = String(req.body && req.body.genieacs_device_id || '').trim();
    const companyId = user.isSuperAdmin ? parseCustomerId(req.body && req.body.company_id) : user.companyId;
    if (!companyId || !customerId || !deviceId || deviceId.length > 512) {
      return fail(res, 400, 'Company, customer and ACS device ID are required.', 'INVALID_INPUT');
    }
    const [customers] = await db.execute(
      'SELECT id FROM customers WHERE id = ? AND company_id = ? AND deleted_at IS NULL LIMIT 1',
      [customerId, companyId]
    );
    if (!customers.length) return fail(res, 404, 'Customer not found in this company.', 'CUSTOMER_NOT_FOUND');

    const [existingLinks] = await db.execute(
      'SELECT company_id, customer_id FROM customer_router_devices WHERE genieacs_device_id = ? LIMIT 1',
      [deviceId]
    );
    if (existingLinks.length && (
      Number(existingLinks[0].company_id) !== companyId ||
      Number(existingLinks[0].customer_id) !== customerId
    )) {
      return fail(res, 409, 'This router is already linked. Use a reviewed transfer process; automatic reassignment is blocked.', 'DEVICE_ALREADY_ENROLLED');
    }

    const devices = await acs.listDevices({ query: { _id: deviceId }, limit: 5 });
    const device = devices.find(item => item.id === deviceId);
    if (!device) return fail(res, 404, 'Device is not currently registered with ACS.', 'ACS_DEVICE_NOT_FOUND');

    await db.execute(
      `INSERT INTO customer_router_devices
       (company_id, customer_id, genieacs_device_id, manufacturer, oui, product_class, model_name, hardware_version, software_version, serial_number, last_inform, enrolled_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE company_id = VALUES(company_id), customer_id = VALUES(customer_id),
         manufacturer = VALUES(manufacturer), oui = VALUES(oui), product_class = VALUES(product_class),
         model_name = VALUES(model_name), hardware_version = VALUES(hardware_version),
         software_version = VALUES(software_version), serial_number = VALUES(serial_number),
         last_inform = VALUES(last_inform), status = 'enrolled'`,
      [companyId, customerId, deviceId, device.manufacturer || null, device.oui || null,
       device.productClass || null, device.modelName || null, device.hardwareVersion || null,
       device.softwareVersion || null, device.serialNumber || null,
       device.lastInform ? new Date(device.lastInform) : null, user.userId || null]
    );
    return res.status(201).json({ success: true, message: 'Router linked to customer.', device: {
      genieacs_device_id: device.id, manufacturer: device.manufacturer, product_class: device.productClass,
      model_name: device.modelName, hardware_version: device.hardwareVersion, software_version: device.softwareVersion,
      serial_number: device.serialNumber, last_inform: device.lastInform
    }});
  } catch (error) {
    console.error('[Customer Router] enroll failed:', error.message);
    return fail(res, 503, 'Unable to enroll router. Verify ACS and database migration.', 'ENROLL_FAILED');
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
       WHERE id = ? AND status = 'enrolled' ${user.isSuperAdmin ? '' : 'AND company_id = ?'} LIMIT 1`,
      user.isSuperAdmin ? [id] : [id, user.companyId]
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
       WHERE id = ? AND status = 'enrolled' ${user.isSuperAdmin ? '' : 'AND company_id = ?'} LIMIT 1`,
      user.isSuperAdmin ? [id] : [id, user.companyId]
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
       WHERE d.id = ? ${user.isSuperAdmin ? '' : 'AND d.company_id = ?'}
       ORDER BY a.id DESC LIMIT 100`,
      user.isSuperAdmin ? [id] : [id, user.companyId]
    );
    return res.json({ success: true, history: rows });
  } catch (error) {
    console.error('[Customer Router] history failed:', error.message);
    return fail(res, 503, 'Unable to load router history.', 'HISTORY_FAILED');
  }
}

async function customerList(req, res) {
  try {
    const customerPk = parseCustomerId(req.auth && req.auth.customerPk);
    const companyId = parseCustomerId(req.auth && req.auth.companyId);
    if (!customerPk || !companyId) return fail(res, 401, 'Customer session required.', 'UNAUTHORIZED');
    const [consents] = await db.execute(
      'SELECT consented_at, revoked_at FROM customer_router_consents WHERE company_id = ? AND customer_id = ? LIMIT 1',
      [companyId, customerPk]
    );
    const consented = !!(consents[0] && consents[0].consented_at && !consents[0].revoked_at);
    const [devices] = await db.execute(
      `SELECT id, genieacs_device_id, manufacturer, product_class, serial_number, last_inform, status
       FROM customer_router_devices
       WHERE company_id = ? AND customer_id = ? AND status = 'enrolled'
       ORDER BY id DESC LIMIT 10`,
      [companyId, customerPk]
    );
    let liveById = new Map();
    if (devices.length) {
      try {
        const liveDevices = await acs.listDevices({
          query: { _id: { $in: devices.map(device => device.genieacs_device_id) } },
          limit: 10
        });
        liveById = new Map(liveDevices.map(device => [device.id, device]));
      } catch (acsError) {
        console.warn('[Customer Router] live customer ACS status unavailable:', acsError.message);
      }
    }
    const visibleDevices = devices.map(device => {
      const live = liveById.get(device.genieacs_device_id);
      return {
        id: device.id,
        manufacturer: device.manufacturer,
        product_class: device.product_class,
        serial_number: device.serial_number,
        last_inform: live && live.lastInform ? live.lastInform : device.last_inform,
        acs_reachable: !!live
      };
    });
    return res.json({ success: true, consented, devices: visibleDevices });
  } catch (error) {
    console.error('[Customer Router] customer list failed:', error.message);
    return fail(res, 503, 'Unable to load your router.', 'CUSTOMER_ROUTER_LIST_FAILED');
  }
}

async function customerConsent(req, res) {
  try {
    const customerPk = parseCustomerId(req.auth && req.auth.customerPk);
    const companyId = parseCustomerId(req.auth && req.auth.companyId);
    if (!customerPk || !companyId) return fail(res, 401, 'Customer session required.', 'UNAUTHORIZED');
    if (!req.body || req.body.accept !== true) return fail(res, 400, 'Explicit consent is required.', 'CONSENT_REQUIRED');
    await db.execute(
      `INSERT INTO customer_router_consents (company_id, customer_id, consented_at, revoked_at)
       VALUES (?, ?, NOW(), NULL)
       ON DUPLICATE KEY UPDATE consented_at = NOW(), revoked_at = NULL`,
      [companyId, customerPk]
    );
    return res.json({ success: true, consented: true });
  } catch (error) {
    console.error('[Customer Router] consent failed:', error.message);
    return fail(res, 503, 'Unable to save router management consent.', 'CONSENT_FAILED');
  }
}

async function customerRevokeConsent(req, res) {
  try {
    const customerPk = parseCustomerId(req.auth && req.auth.customerPk);
    const companyId = parseCustomerId(req.auth && req.auth.companyId);
    await db.execute(
      'UPDATE customer_router_consents SET revoked_at = NOW() WHERE company_id = ? AND customer_id = ?',
      [companyId, customerPk]
    );
    return res.json({ success: true, consented: false });
  } catch (error) {
    console.error('[Customer Router] consent revoke failed:', error.message);
    return fail(res, 503, 'Unable to revoke router management consent.', 'CONSENT_REVOKE_FAILED');
  }
}

async function customerSetWifi(req, res) {
  try {
    const customerPk = parseCustomerId(req.auth && req.auth.customerPk);
    const companyId = parseCustomerId(req.auth && req.auth.companyId);
    const id = parseCustomerId(req.params.id);
    const ssid = String(req.body && req.body.ssid || '').trim();
    const password = String(req.body && req.body.password || '');
    if (!ssid || ssid.length > 32 || /[\\r\\n]/.test(ssid) || password.length < 8 || password.length > 63 || /[\\r\\n]/.test(password)) {
      return fail(res, 400, 'Wi-Fi SSID and an 8–63 character password are required.', 'INVALID_WIFI');
    }
    const [consents] = await db.execute(
      'SELECT id FROM customer_router_consents WHERE company_id = ? AND customer_id = ? AND consented_at IS NOT NULL AND revoked_at IS NULL LIMIT 1',
      [companyId, customerPk]
    );
    if (!consents.length) return fail(res, 403, 'Enable router management consent first.', 'CONSENT_REQUIRED');
    const [devices] = await db.execute(
      `SELECT id, genieacs_device_id FROM customer_router_devices
       WHERE id = ? AND company_id = ? AND customer_id = ? AND status = 'enrolled' LIMIT 1`,
      [id, companyId, customerPk]
    );
    if (!devices.length) return fail(res, 404, 'Your router was not found.', 'ROUTER_NOT_FOUND');
    const liveDevices = await acs.listDevices({ query: { _id: devices[0].genieacs_device_id }, limit: 1 });
    const live = liveDevices.find(item => item.id === devices[0].genieacs_device_id);
    if (!live || getOnlineStatus(live.lastInform) !== 'ONLINE') {
      return fail(res, 409, 'Router is not currently reachable by ACS.', 'ROUTER_NOT_ONLINE');
    }
    const values = [['wifi.ssid', ssid], ['wifi.password', password]].map(([logicalName, value]) => {
      const path = resolveWritableParameterPath(live, logicalName);
      if (!path) throw new Error('Unsupported router parameter: ' + logicalName);
      return [path, value];
    });
    const result = await acs.queueTask(devices[0].genieacs_device_id, buildSetParameterValuesTask(values));
    const taskId = result && (result._id || result.id) ? String(result._id || result.id).slice(0, 160) : null;
    await db.execute(
      'INSERT INTO customer_router_audit (company_id, customer_id, router_device_id, actor_user_id, action, task_id, result) VALUES (?, ?, ?, NULL, ?, ?, ?)',
      [companyId, customerPk, id, 'customer_wifi_update', taskId, 'queued']
    );
    return res.json({ success: true, queued: true, task_id: taskId, message: 'Wi-Fi change queued. Router must be online with ACS.' });
  } catch (error) {
    console.error('[Customer Router] customer Wi-Fi update failed:', error.message);
    if (/Unsupported router parameter/.test(error.message)) return fail(res, 409, 'This router firmware does not expose a supported Wi-Fi parameter.', 'ROUTER_PARAMETER_UNSUPPORTED');\n    if (/Unsupported router parameter/.test(error.message)) return fail(res, 409, 'This router firmware does not expose a supported Wi-Fi parameter.', 'ROUTER_PARAMETER_UNSUPPORTED');
    return fail(res, 503, 'Unable to queue Wi-Fi change. Router may be offline or unsupported.', 'CUSTOMER_WIFI_FAILED');
  }
}

module.exports = { customerConsent, customerList, customerRevokeConsent, customerSetWifi, discover, enroll, history, list, refresh, searchCustomers, setPppoe, setWifi };
