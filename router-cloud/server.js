'use strict';

require('dotenv').config();

const path = require('node:path');
const express = require('express');
const session = require('express-session');
const MySQLStore = require('express-mysql-session')(session);
const bcrypt = require('bcrypt');
const helmet = require('helmet');
const rateLimitModule = require('express-rate-limit');
const rateLimit = rateLimitModule.rateLimit || rateLimitModule;

const db = require('../config/database');
const routerController = require('../controllers/router-management/customerRouter.controller');
const { createGenieAcsService } = require('../services/router-management/genieacs.service');
const acsService = createGenieAcsService();
const { buildPrincipal, isAdminRole } = require('./auth');
const { matchAcsDevicesToCustomers } = require('./auto-link');

const app = express();
const PORT = Number(process.env.ROUTER_CLOUD_PORT || 3100);
const COOKIE_NAME = 'routercloud.sid';
const COOKIE_SECURE = process.env.NODE_ENV === 'production';
const PUBLIC_DIR = path.join(__dirname, 'public');

if (!process.env.ROUTER_CLOUD_SESSION_SECRET || process.env.ROUTER_CLOUD_SESSION_SECRET.length < 48) {
  throw new Error('ROUTER_CLOUD_SESSION_SECRET must be set to at least 48 characters.');
}
if (!Number.isInteger(PORT) || PORT < 1024 || PORT > 65535) {
  throw new Error('ROUTER_CLOUD_PORT must be a valid unprivileged TCP port.');
}

app.disable('x-powered-by');
app.set('trust proxy', 1);
app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      scriptSrc: ["'self'"],
      styleSrc: ["'self'"],
      imgSrc: ["'self'", 'data:'],
      connectSrc: ["'self'"],
      objectSrc: ["'none'"],
      baseUri: ["'self'"],
      frameAncestors: ["'none'"],
      formAction: ["'self'"]
    }
  },
  referrerPolicy: { policy: 'same-origin' }
}));
app.use((req, res, next) => {
  res.setHeader('Cache-Control', 'no-store');
  if (COOKIE_SECURE && (!req.secure || req.hostname !== 'acs.amaderbill.com')) {
    return res.status(400).send('HTTPS Router Cloud host required.');
  }
  next();
});
app.use(express.json({ limit: '32kb' }));
app.use(express.urlencoded({ extended: false, limit: '16kb' }));

const sessionStore = new MySQLStore({
  host: process.env.DB_HOST || '127.0.0.1',
  port: Number(process.env.DB_PORT || 3306),
  user: process.env.DB_USER || 'root',
  password: process.env.DB_PASSWORD || '',
  database: process.env.DB_NAME || 'ispbilling',
  schema: { tableName: 'router_cloud_sessions' },
  createDatabaseTable: false,
  clearExpired: true,
  checkExpirationInterval: 15 * 60 * 1000,
  expiration: 8 * 60 * 60 * 1000
});

app.use(session({
  name: COOKIE_NAME,
  secret: process.env.ROUTER_CLOUD_SESSION_SECRET,
  store: sessionStore,
  resave: false,
  saveUninitialized: false,
  rolling: true,
  cookie: {
    httpOnly: true,
    secure: COOKIE_SECURE,
    sameSite: 'lax',
    path: '/',
    maxAge: 8 * 60 * 60 * 1000
  }
}));

function csrfToken(req) {
  if (!req.session.csrf_token) {
    const crypto = require('node:crypto');
    req.session.csrf_token = crypto.randomBytes(32).toString('hex');
  }
  return req.session.csrf_token;
}

function validOrigin(req) {
  const origin = String(req.get('origin') || '');
  const expected = COOKIE_SECURE ? 'https://acs.amaderbill.com' : null;
  if (expected) return origin === expected;
  return origin === 'http://localhost:3100' ||
    origin === 'http://127.0.0.1:3100' ||
    origin === 'https://acs.amaderbill.com';
}

function requireCsrf(req, res, next) {
  const crypto = require('node:crypto');
  const expected = String(req.session && req.session.csrf_token || '');
  const supplied = String(req.get('x-csrf-token') || req.body && req.body.csrf_token || '');
  if (!validOrigin(req) || !expected || expected.length !== supplied.length ||
      !crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(supplied))) {
    return res.status(403).json({ success: false, code: 'CSRF_REJECTED', message: 'Security token expired. Refresh and try again.' });
  }
  next();
}

async function loadActiveUser(userId) {
  const [rows] = await db.execute(
    'SELECT id, username, fullname, role, status, company_id FROM users WHERE id = ? LIMIT 1',
    [userId]
  );
  if (!rows.length) return null;
  try {
    return buildPrincipal(rows[0]);
  } catch {
    return null;
  }
}

async function requireRouterAuth(req, res, next) {
  if (!req.session || !req.session.user_id) {
    return res.status(401).json({ success: false, code: 'AUTH_REQUIRED', message: 'Please sign in to Router Cloud.' });
  }
  try {
    const principal = await loadActiveUser(req.session.user_id);
    if (!principal) {
      return req.session.destroy(() => {
        res.clearCookie(COOKIE_NAME, { httpOnly: true, secure: COOKIE_SECURE, sameSite: 'lax', path: '/' });
        res.status(401).json({ success: false, code: 'SESSION_INVALID', message: 'Your account is inactive or no longer permitted.' });
      });
    }
    req.principal = principal;
    req.session.role = principal.role;
    req.session.company_id = principal.companyId;
    req.session.username = principal.username;
    next();
  } catch (error) {
    console.error('[Router Cloud] session verification failed:', error.message);
    res.status(503).json({ success: false, code: 'AUTH_CHECK_FAILED', message: 'Unable to verify your account right now.' });
  }
}

function requireRouterPermission(permissionKey) {
  return async (req, res, next) => {
    if (isAdminRole(req.principal.role)) return next();
    try {
      const [rows] = await db.execute(
        'SELECT allowed FROM user_permissions WHERE user_id = ? AND company_id = ? AND permission_key = ? LIMIT 1',
        [req.principal.userId, req.principal.companyId, permissionKey]
      );
      if (!rows.length || Number(rows[0].allowed) !== 1) {
        return res.status(403).json({ success: false, code: 'PERMISSION_REQUIRED', permission: permissionKey, message: 'You do not have permission to manage routers.' });
      }
      next();
    } catch (error) {
      console.error('[Router Cloud] permission check failed:', error.message);
      res.status(503).json({ success: false, code: 'PERMISSION_CHECK_FAILED', message: 'Unable to verify permissions.' });
    }
  };
}

const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: { success: false, code: 'LOGIN_RATE_LIMIT', message: 'Too many sign-in attempts. Please try again later.' }
});

app.get('/healthz', (req, res) => res.json({ ok: true, service: 'router-cloud' }));

app.get('/api/session', async (req, res) => {
  const token = csrfToken(req);
  if (!req.session.user_id) return res.json({ authenticated: false, csrfToken: token });
  try {
    const principal = await loadActiveUser(req.session.user_id);
    if (!principal) {
      return req.session.destroy(() => {
        res.clearCookie(COOKIE_NAME, { httpOnly: true, secure: COOKIE_SECURE, sameSite: 'lax', path: '/' });
        res.status(401).json({ authenticated: false, message: 'Please sign in again.' });
      });
    }
    req.session.role = principal.role;
    req.session.company_id = principal.companyId;
    return res.json({
      authenticated: true,
      csrfToken: token,
      user: {
        username: principal.username,
        displayName: principal.displayName,
        role: principal.role,
        companyId: principal.companyId,
      }
    });
  } catch (error) {
    console.error('[Router Cloud] session read failed:', error.message);
    res.status(503).json({ success: false, message: 'Unable to verify your account.' });
  }
});

app.post('/api/login', loginLimiter, requireCsrf, async (req, res) => {
  const username = String(req.body && req.body.username || '').trim().toLowerCase();
  const password = String(req.body && req.body.password || '');
  if (!username || !password || username.length > 120 || password.length > 1024) {
    return res.status(400).json({ success: false, code: 'INVALID_CREDENTIALS', message: 'Enter your AmaderBill username and password.' });
  }
  try {
    const [users] = await db.execute(
      'SELECT id, username, password, fullname, role, status, company_id FROM users WHERE LOWER(username) = ? LIMIT 2',
      [username]
    );
    if (users.length !== 1) {
      return res.status(401).json({ success: false, code: 'LOGIN_FAILED', message: 'Invalid username or password.' });
    }
    const user = users[0];
    let matches = false;
    try { matches = await bcrypt.compare(password, user.password); } catch { matches = false; }
    if (!matches) {
      return res.status(401).json({ success: false, code: 'LOGIN_FAILED', message: 'Invalid username or password.' });
    }
    if (String(user.status || '').toLowerCase() !== 'active') {
      return res.status(403).json({ success: false, code: 'ACCOUNT_INACTIVE', message: 'Your AmaderBill account is not active.' });
    }
    let principal;
    try { principal = buildPrincipal(user); } catch {
      return res.status(403).json({ success: false, code: 'ROLE_NOT_ALLOWED', message: 'This account cannot access Router Cloud.' });
    }
    await new Promise((resolve, reject) => req.session.regenerate(error => error ? reject(error) : resolve()));
    req.session.user_id = principal.userId;
    req.session.username = principal.username;
    req.session.role = principal.role;
    req.session.company_id = principal.companyId;
    req.session.csrf_token = require('node:crypto').randomBytes(32).toString('hex');
    await new Promise((resolve, reject) => req.session.save(error => error ? reject(error) : resolve()));
    return res.json({
      success: true,
      csrfToken: req.session.csrf_token,
      user: {
        username: principal.username,
        displayName: principal.displayName,
        role: principal.role,
        companyId: principal.companyId,
      }
    });
  } catch (error) {
    console.error('[Router Cloud] login failed:', error.message);
    res.status(503).json({ success: false, code: 'LOGIN_UNAVAILABLE', message: 'Sign-in is temporarily unavailable.' });
  }
});

app.post('/api/logout', requireRouterAuth, requireCsrf, (req, res) => {
  req.session.destroy(error => {
    if (error) return res.status(500).json({ success: false, message: 'Unable to sign out.' });
    res.clearCookie(COOKIE_NAME, { httpOnly: true, secure: COOKIE_SECURE, sameSite: 'lax', path: '/' });
    res.json({ success: true });
  });
});

const routerApi = express.Router();
routerApi.use(requireRouterAuth);
async function autoLinkCompanyRouters(companyId, actorUserId) {
  const [customers] = await db.execute(
    `SELECT id, pppoe_username FROM customers
     WHERE company_id = ? AND deleted_at IS NULL
       AND pppoe_username IS NOT NULL AND TRIM(pppoe_username) <> ''`,
    [companyId]
  );
  if (!customers.length) return { linked: 0, ambiguousUsernameCount: 0 };

  // A PPPoE ID reused by another ISP cannot identify which tenant owns a shared-ACS device.
  // Block those identities rather than allowing the first ISP to claim the router.
  const usernames = [...new Set(customers.map(row => String(row.pppoe_username || '').trim().toLowerCase()).filter(Boolean))];
  const ambiguousUsernames = new Set();
  for (let offset = 0; offset < usernames.length; offset += 500) {
    const batch = usernames.slice(offset, offset + 500);
    const [ambiguousRows] = await db.execute(
      `SELECT LOWER(TRIM(pppoe_username)) AS username
       FROM customers
       WHERE deleted_at IS NULL AND LOWER(TRIM(pppoe_username)) IN (${batch.map(() => '?').join(',')})
       GROUP BY LOWER(TRIM(pppoe_username))
       HAVING COUNT(DISTINCT company_id) > 1`,
      batch
    );
    for (const row of ambiguousRows) ambiguousUsernames.add(row.username);
  }
  const safeCustomers = customers.filter(row => !ambiguousUsernames.has(String(row.pppoe_username || '').trim().toLowerCase()));
  if (!safeCustomers.length) return { linked: 0, ambiguousUsernameCount: ambiguousUsernames.size };

  const allDevices = [];
  for (let skip = 0; ; skip += 500) {
    const batch = await acsService.listDevices({ limit: 500, skip });
    allDevices.push(...batch);
    if (batch.length < 500) break;
  }
  const matches = matchAcsDevicesToCustomers(allDevices, safeCustomers);
  let linked = 0;
  for (const { device, customer } of matches) {
    const [existing] = await db.execute(
      'SELECT company_id, customer_id FROM customer_router_devices WHERE genieacs_device_id = ? LIMIT 1',
      [device.id]
    );
    if (existing.length) continue;
    try {
      await db.execute(
        `INSERT INTO customer_router_devices
         (company_id, customer_id, genieacs_device_id, manufacturer, oui, product_class, model_name,
          hardware_version, software_version, serial_number, last_inform, enrolled_by)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [companyId, customer.id, device.id, device.manufacturer || null, device.oui || null,
          device.productClass || null, device.modelName || null, device.hardwareVersion || null,
          device.softwareVersion || null, device.serialNumber || null,
          device.lastInform ? new Date(device.lastInform) : null, actorUserId || null]
      );
      linked += 1;
    } catch (error) {
      if (!error || error.code !== 'ER_DUP_ENTRY') throw error;
    }
  }
  return { linked, ambiguousUsernameCount: ambiguousUsernames.size };
}

routerApi.get('/setup', (req, res) => res.json({
  success: true,
  acsUrl: process.env.GENIEACS_CWMP_URL || 'https://acs.amaderbill.com:7547/',
  protocol: 'CWMP / TR-069'
}));
routerApi.get('/devices', requireRouterPermission('customer_list'), async (req, res) => {
  try {
    const sync = await autoLinkCompanyRouters(req.principal.companyId, req.principal.userId);
    if (sync.ambiguousUsernameCount) {
      req.routerCloudWarnings = [
        `${sync.ambiguousUsernameCount} PPPoE ID অন্য ISP account-এও আছে; ভুল router link ঠেকাতে সেগুলো Auto-Link করা হয়নি।`
      ];
    }
  } catch (error) {
    console.warn('[Router Cloud] automatic ACS discovery unavailable:', error.message);
    req.routerCloudWarnings = ['ACS এখন পাওয়া যাচ্ছে না; আগে থেকে যুক্ত router-গুলো দেখানো হচ্ছে।'];
  }
  return routerController.list(req, res);
});
routerApi.post('/devices/:id/pppoe', requireCsrf, requireRouterPermission('customer_router_manage'), routerController.setPppoe);
routerApi.post('/devices/:id/wifi', requireCsrf, requireRouterPermission('customer_router_manage'), routerController.setWifi);
routerApi.post('/devices/:id/refresh', requireCsrf, requireRouterPermission('customer_router_manage'), routerController.refresh);
routerApi.get('/devices/:id/history', requireRouterPermission('customer_list'), routerController.history);
app.use('/api/routers', routerApi);

app.use(express.static(PUBLIC_DIR, { index: false, etag: true, maxAge: COOKIE_SECURE ? '1h' : 0 }));
app.get('/', (req, res) => res.sendFile(path.join(PUBLIC_DIR, 'index.html')));

app.use((error, req, res, next) => {
  console.error('[Router Cloud] unhandled request error:', error.message);
  if (res.headersSent) return next(error);
  res.status(500).json({ success: false, message: 'Unexpected Router Cloud error.' });
});

if (require.main === module) {
  const host = process.env.ROUTER_CLOUD_HOST || '127.0.0.1';
  app.listen(PORT, host, () => {
    console.log('[Router Cloud] listening on ' + host + ':' + PORT);
  });
}

module.exports = { app, requireRouterAuth, requireRouterPermission, requireCsrf };
