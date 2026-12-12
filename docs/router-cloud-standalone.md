# AmaderBill Router Cloud — standalone application plan

## Product boundary

- `acs.amaderbill.com` is a separate Router Cloud application dedicated only to customer-router management.
- Do not add a Router Cloud menu, SSO endpoint, login change, route, page, or feature to the existing `app.amaderbill.com` billing application.
- Router Cloud authenticates against the existing AmaderBill `users` table and verifies the same bcrypt password hash. It does not create another ISP/user directory or a second password.
- Router Cloud has its own host-only session cookie and session table. It never reads or shares the billing browser session cookie.
- No billing, recharge, invoice, wallet, payment gateway, package billing, or MikroTik billing functions belong in Router Cloud.
- ISP users are always scoped to their current database `company_id`. Super Admin may discover unassigned ACS devices and enroll them to a company/customer.

## Architecture

### Separate process and host

- Standalone Express entry point: `router-cloud/server.js`.
- Default listener: `127.0.0.1:3100`; do not expose this port publicly.
- Nginx for `acs.amaderbill.com` proxies HTTPS web requests to `http://127.0.0.1:3100`.
- Keep the existing billing vhost untouched.
- Keep GenieACS CWMP public on TCP 7547. Keep NBI 7557, FS 7567, GenieACS UI 3000, MongoDB 27017, and Router Cloud 3100 private.
- The Router Cloud page has its own navigation, styles, JavaScript and responsive dashboard. It does not load the billing app sidebar or topbar.

### Existing AmaderBill credentials, isolated login

1. User opens `https://acs.amaderbill.com`.
2. Router Cloud looks up the existing AmaderBill username in `users` and verifies the submitted password with the existing bcrypt hash.
3. Only active accounts with the same role allow-list used by AmaderBill login may sign in.
4. Router Cloud regenerates its own Express session and stores the current user ID, role and company ID.
5. On every authenticated API request, Router Cloud re-reads the user record. Disabled/deleted users and accounts whose role is no longer allowed lose access immediately.
6. The cookie is named `routercloud.sid`, is host-only (no `Domain` attribute), Secure, HttpOnly and SameSite=Lax in production.
7. Router Cloud logout destroys only its own session. Billing login/session behavior is unaffected.

There is no SSO handoff and no shared parent-domain cookie. Users may need to enter their existing AmaderBill credentials once on the Router Cloud host; the password is not changed or copied to a new account.

### Authentication and authorization safeguards

- Login uses bcrypt against `users.password`; never store or log submitted passwords.
- Rate-limit login attempts.
- Use session regeneration after successful login.
- Require HTTPS and the exact ACS host in production.
- Use CSRF token plus same-origin validation for every state-changing request, including login/logout.
- Revalidate active account, role and company membership on each API request.
- Derive tenant scope from the server-side session. Ignore browser-supplied company IDs for ordinary ISP users.
- Super Admin-only discovery and enrollment are enforced on the server, not just hidden in the UI.
- Never expose GenieACS NBI credentials or proxy arbitrary NBI paths from the browser.

## Router Cloud dashboard

- Overview: linked, ACS-online, offline and unknown router counts.
- Router inventory: customer, model, manufacturer, hardware/firmware, serial, last inform and status.
- Router details: ACS identity, capability state and audit history.
- Actions: refresh, PPPoE and Wi-Fi changes only when the router is recently reachable and the exact writable parameter path is verified.
- Discovery: show only unassigned ACS devices to Super Admin.
- Enrollment: Super Admin searches a company customer and links an unassigned device. Duplicate device claims are rejected.
- ISP users see only their own company. Super Admin can select a company for inventory.
- Bengali/English-ready labels, responsive layout, accessible contrast and keyboard controls.
- Do not claim every router supports remote configuration. A reported model is not proof that its firmware exposes a writable TR-069 parameter.

## Database

Dedicated Router Cloud session table migration:

- `router_cloud_sessions`: independent session IDs, expiry and serialized session data.
- No new user table and no password copy.
- Existing `customer_router_devices` and `customer_router_audit` tables are reused.
- Existing billing tables and billing session table are not modified by this Router Cloud feature.

For production, use a dedicated MySQL user for Router Cloud with only the required permissions:
- SELECT on `users`, `user_permissions`, `customers`, `customer_router_devices`, and `customer_router_audit`.
- INSERT on `customer_router_devices` and `customer_router_audit`.
- SELECT/INSERT/UPDATE/DELETE on `router_cloud_sessions`.

## Environment for the separate process

Set these in a dedicated root-readable environment file for the Router Cloud service, not in the billing application's runtime environment:

- `NODE_ENV=production`
- `ROUTER_CLOUD_HOST=127.0.0.1`
- `ROUTER_CLOUD_PORT=3100`
- `ROUTER_CLOUD_SESSION_SECRET`: generate a new random secret of at least 48 characters.
- `DB_USER` and `DB_PASSWORD`: dedicated least-privilege Router Cloud DB account.
- `GENIEACS_NBI_URL=http://127.0.0.1:7557`

Do not reuse the billing `SESSION_SECRET` as the Router Cloud session secret. Do not put credentials in the NBI URL.

## Deployment outline — not executed

1. Review and merge the code only after CI and security review.
2. Apply `database/migrations/20261212_router_cloud_sessions.sql` after taking and verifying a fresh database backup.
3. Create the dedicated DB user and protected Router Cloud environment file.
4. Create a separate systemd service running `npm run start:router-cloud` on loopback port 3100.
5. Add HTTPS reverse proxy for `acs.amaderbill.com` to port 3100, retaining ACME renewal and existing CWMP TLS configuration.
6. Verify the billing vhost, CWMP port 7547 and private GenieACS ports are unchanged.
7. Test sign-in, disabled-account rejection, cross-tenant isolation, CSRF, discovery, enrollment, router actions and logout using a real ACS-capable CPE.
8. Deploy only after explicit production authorization.

No production migration, environment change, Nginx change, PM2 restart, systemd start or deployment is part of this GitHub change.

## Acceptance criteria

- Existing AmaderBill username/password work on ACS without creating a second account or password.
- No code or UI change is required in the billing application.
- Router Cloud sessions are isolated from `ispbilling.sid` and cannot access billing pages or APIs.
- Disabled users and stale role/company memberships lose Router Cloud access.
- ISP A cannot list, inspect, refresh or modify ISP B's routers by changing URL, query, body or device ID.
- Only Super Admin can discover/enroll unassigned ACS devices.
- Expired/replayed device enrollment attempts cannot silently reassign an existing router.
- No billing, recharge, payment, invoice, wallet or MikroTik billing function appears in Router Cloud.
- GenieACS private ports remain inaccessible from the public Internet; only CWMP 7547 remains public.
- CI and security regression tests pass before merge.
