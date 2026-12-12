# AmaderBill Router Cloud — subdomain and SSO implementation plan

## Product boundary

- Keep the existing billing application at `app.amaderbill.com` unchanged for normal billing, customer, payment and MikroTik workflows.
- Use `acs.amaderbill.com` as the separate Router Cloud product surface.
- ISP users must authenticate with their existing AmaderBill account. Do not create a second password or independent ISP user directory.
- A company-scoped user may only see routers belonging to their own `company_id`. Super Admin may discover unassigned GenieACS devices and enroll them to a company/customer.

## Current implementation facts

- The existing Express app mounts `/api/customer-routers` and protects it with the current AmaderBill session.
- The current session cookie is named `ispbilling.sid`, is host-only (no `Domain` attribute), and is stored in MySQL. Therefore a login on `app.amaderbill.com` is **not automatically available** to `acs.amaderbill.com`.
- GenieACS NBI is intentionally loopback-only at `127.0.0.1:7557`; do not publish it.
- The router-management controller already enforces company scoping for linked-device list and command operations, and blocks automatic reassignment of an enrolled ACS device.
- The current router-management screen is embedded in the billing app. It is not yet a standalone Router Cloud dashboard.

## Required architecture

### 1. Separate host surface

Serve a purpose-built Router Cloud SPA/page on the ACS host, with its own navigation, visual system, responsive layout and assets. The page must not load the billing app sidebar/topbar or modify existing billing pages.

Nginx should route only the Router Cloud host to the Router Cloud application surface. Preserve the existing CWMP listener on TCP 7547 and keep GenieACS NBI (7557), file server (7567), UI (3000), and MongoDB (27017) private. Do not change the existing `app.amaderbill.com` virtual host while introducing the new host.

### 2. Existing-account SSO (no shared parent-domain session cookie)

Do **not** widen the existing `ispbilling.sid` cookie to `.amaderbill.com` just to make SSO work. That would expose the billing session cookie to every subdomain.

Use a one-time authorization-code exchange:

1. An authenticated user clicks Router Cloud in the billing app.
2. Billing backend verifies the current active user and issues a cryptographically random, short-lived, single-use authorization code.
3. Persist only a hash of the code, plus user ID, intended audience (`acs.amaderbill.com`), expiry and consumed timestamp. Bind it to an allow-listed return URL; never accept an arbitrary redirect URL.
4. Browser is redirected to the fixed ACS callback with the code.
5. ACS callback atomically consumes the code (single-use), re-reads the active user and current role/company from the database, then creates a separate Router Cloud session.
6. Set a host-only, Secure, HttpOnly, SameSite=Lax cookie for `acs.amaderbill.com`. Do not reuse or expose the billing session ID.
7. Logout from Router Cloud clears only its own session. Provide an explicit “Back to Billing” link. Expired/invalid/replayed codes fail closed and return the user to the billing login page.

The code must have high entropy, a maximum lifetime of 60–90 seconds, rate limits, constant-time hash comparison where applicable, atomic consume semantics, and no logging of the raw code. Use CSRF protection for state-changing endpoints. Validate Origin/Host and enforce HTTPS.

### 3. Router Cloud authorization

- On every request, load/verify current account status, role and company membership; do not trust company IDs supplied by the browser.
- Derive tenant scope from the authenticated server-side principal.
- ISP users cannot call discovery or enrollment for unassigned GenieACS devices.
- Super Admin-only discovery/enrollment must remain server-enforced.
- Every read, refresh, command, enrollment, transfer and export must be company-scoped and audited.
- Never expose GenieACS NBI credentials or proxy arbitrary NBI paths from the browser.
- Never claim universal router support. Only execute parameter writes when the live device exposes a verified writable parameter path and the router is recently reachable through ACS.

### 4. Dashboard information architecture

- Overview: total linked, ACS-online, offline, unknown, recently seen and task status.
- Router inventory: customer, model, manufacturer, hardware/firmware, serial, last inform, status and search/filter.
- Router detail: device identity, supported capabilities, connection history and audit timeline.
- Actions: refresh, PPPoE and Wi-Fi changes only when the specific parameter path is verified; show queued/applied/failed status honestly.
- Enrollment: Super Admin only, with explicit company/customer assignment and duplicate-device protection.
- Company context: ISP users see only their own company; Super Admin has a company selector.
- Colorful but accessible design: clear status colors, readable contrast, keyboard support, mobile responsive layout, Bengali/English localization.

### 5. Data and operational safeguards

- Add a dedicated Router Cloud session store/table and one-time SSO authorization-code table via a reviewed migration.
- Add indexes for code hash, expiry and tenant/device lookups; purge expired SSO records.
- Keep existing customer-router tables and current billing workflows intact.
- Back up the database before migration. Test migration on a copy/staging database first.
- Add tests for expired/replayed SSO code, disabled user, role/company changes after code issue, open-redirect attempts, CSRF, cross-tenant list/detail/action access, super-admin discovery/enrollment, and session isolation.
- Verify that no production migration, Nginx change, PM2 restart or deployment happens as part of a GitHub-only change.

## Delivery phases

1. Implement SSO primitives, isolated Router Cloud session, tenant-aware API boundary and automated security tests.
2. Build the standalone colorful dashboard against those APIs.
3. Add the ACS-host Nginx site and TLS routing without changing the billing host or CWMP listener.
4. Stage and test with a real ACS-capable CPE, then deploy only after explicit production authorization.

## Acceptance criteria

- A user logs in once at `app.amaderbill.com` and opens `acs.amaderbill.com` without entering a second password.
- Direct unauthenticated access to ACS redirects to billing login; a copied/replayed/expired SSO code cannot create a session.
- ISP A cannot list, inspect, refresh or modify ISP B's router by changing URL, query, body or device ID.
- Existing billing login/session behavior and billing routes remain unchanged.
- GenieACS private ports remain inaccessible from the public Internet; only the CWMP listener remains public.
- Router Cloud displays actual device data and truthful capability/command states, not fabricated sample values.
- CI and security regression tests pass before merge.
