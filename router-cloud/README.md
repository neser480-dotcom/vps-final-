# Router Cloud service

This directory is a standalone application for `https://acs.amaderbill.com`. It does not run inside the billing Express app and does not add routes or UI to `app.amaderbill.com`.

## Local start

1. Install the repository dependencies with `npm ci`.
2. Set `ROUTER_CLOUD_SESSION_SECRET` to a random secret of at least 48 characters.
3. Set the existing database connection environment values (`DB_USER`, `DB_PASSWORD`) and `GENIEACS_NBI_URL=http://127.0.0.1:7557`.
4. Apply `database/migrations/20261212_router_cloud_sessions.sql` to the development database.
5. Run `npm run start:router-cloud`.

The service binds to `127.0.0.1:3100` by default. It must not be exposed directly to the Internet.

## Production service environment

Use a dedicated protected environment file, separate from the billing application's runtime environment:

```ini
NODE_ENV=production
ROUTER_CLOUD_HOST=127.0.0.1
ROUTER_CLOUD_PORT=3100
ROUTER_CLOUD_SESSION_SECRET=<new random secret, at least 48 characters>
DB_USER=<least-privilege Router Cloud DB user>
DB_PASSWORD=<DB password>
DB_HOST=127.0.0.1
DB_PORT=3306
DB_NAME=ispbilling
GENIEACS_NBI_URL=http://127.0.0.1:7557
GENIEACS_CWMP_URL=https://acs.amaderbill.com:7547/
```

Do not reuse `SESSION_SECRET`. Do not add a `Domain` attribute to the Router Cloud cookie. The service uses `routercloud.sid` and the separate `router_cloud_sessions` table.


## ISP login and automatic router matching

- Router Cloud uses the existing AmaderBill username/password and reads the active user's `company_id` from the database. No separate ISP registration or Super Admin workflow is used.
- Every router inventory refresh reads the ACS inventory and compares the router's reported PPPoE username only with non-deleted customers in that authenticated company.
- A link is created only when exactly one customer and exactly one ACS device have that normalized PPPoE username, and that username is not reused by another company. Missing, duplicate, or cross-company ambiguous identities are left unlinked; a device already linked to any company is never silently reassigned.
- ACS device IDs, customer rows, and returned router inventory remain company-scoped. Because one shared GenieACS inventory cannot distinguish two ISPs that reuse the same PPPoE username, those cross-company duplicates are deliberately blocked until a separate tenant-specific router identity is available; the UI reports the reason rather than exposing or claiming the device.
- The Router Cloud setup page shows the CWMP URL. The router must have CWMP/TR-069 enabled and be able to send an Inform to the public listener. The default URL is `https://acs.amaderbill.com:7547/`; set `GENIEACS_CWMP_URL` if the deployment URL changes.
- The first CWMP configuration must be entered in the router's own authorized Web Panel or through an already available provisioning channel. A router that has never contacted ACS cannot be remotely configured by ACS. PPPoE username visibility also depends on the router firmware exposing that parameter to CWMP.
- ACS URL and credentials are distinct from Connection Request credentials. Do not invent credentials; only enter ACS authentication values if the GenieACS CWMP listener has been explicitly configured to require them.

## Reverse proxy

Configure only the `acs.amaderbill.com` HTTPS virtual host to proxy to the loopback service. Keep the existing billing virtual host and GenieACS CWMP TLS listener unchanged.

Example HTTPS location:

```nginx
location / {
    proxy_pass http://127.0.0.1:3100;
    proxy_http_version 1.1;
    proxy_set_header Host $host;
    proxy_set_header X-Real-IP $remote_addr;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto https;
}
```

Do not proxy NBI 7557, FS 7567, GenieACS UI 3000, MongoDB 27017 or port 3100 to the public Internet. Only the CWMP listener on TCP 7547 is intended to be public.

## Tests

```sh
npm run test:router-cloud
node --check router-cloud/server.js
node --check router-cloud/public/app.js
```

Production deployment is a separate approval step. Do not apply the migration, create service credentials, edit Nginx, start systemd or restart the billing PM2 app as part of GitHub development.
