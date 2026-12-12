# Router Management: VPS Deployment Readiness

## Current delivery boundary

This branch adds the AmaderBill-side ACS adapter, tenant-scoped router registry, Admin web/mobile screens, model/firmware identity discovery, and bounded PPPoE/Wi-Fi task submission.

It does **not** yet provide a production-ready native Web Admin tunnel or browser proxy. Do not enable a Direct Web Admin button or expose router admin ports. Tenda F6 documentation describes remote web management through its WAN address and a configured port, but this depends on a reachable public WAN address and is not a safe CGNAT-independent tunnel. Never use the firmware's "All IPs" management setting. See [Tenda F6 datasheet](https://static.tenda.com.cn/tdeweb/download/F6/F6%20Datasheet.pdf) and [F6 user guide](https://www.manualslib.com/manual/1805626/Tenda-F6.html).

Model identity is discovered from GenieACS `DeviceID`, TR-098 and TR-181 fields, including model, hardware and software versions. A reported model name is not proof that its writable parameter paths work. Validate exact model/firmware before using remote configuration.

## Required topology

- CPE devices initiate CWMP sessions to the public TLS-protected GenieACS CWMP endpoint.
- GenieACS NBI remains on loopback (`127.0.0.1:7557`) or a private authenticated network only. Standard GenieACS NBI is unauthenticated by design; do not expose it to the public Internet.
- MongoDB and GenieACS internal services remain private.
- AmaderBill Node process calls NBI using `GENIEACS_NBI_URL=http://127.0.0.1:7557`.
- Do not publish router admin ports, NBI port 7557, MongoDB, or tunnel control ports publicly.

Official references:
- [GenieACS API reference](https://docs.genieacs.com/en/latest/api-reference.html)
- [GenieACS environment variables and NBI interface defaults](https://genieacs.readthedocs.io/en/latest/environment-variables.html)

## Application environment

Optional settings:

```dotenv
GENIEACS_NBI_URL=http://127.0.0.1:7557
GENIEACS_NBI_TIMEOUT_MS=8000
# Leave unset/false for loopback NBI. Remote NBI requires HTTPS and a separately authenticated private path.
GENIEACS_NBI_ALLOW_REMOTE=false
```

Do not put NBI credentials in the URL. The adapter rejects URL userinfo and non-HTTPS remote NBI endpoints.

## Pre-deployment gate

1. Confirm the target GitHub PR head and base are current; review the diff before merge.
2. Take a verified database backup and verify it can be restored. Keep `.env`, Firebase credentials and uploaded files untouched.
3. Install and configure MongoDB/GenieACS separately; verify CWMP TLS connectivity from a lab CPE.
4. Confirm NBI answers only from the VPS loopback interface.
5. Apply `database/migrations/20261212_customer_router_acs.sql` once, using the project's approved migration process. Do not apply it manually to production without a backup and an approved maintenance window.
6. Deploy application code only after CI passes. Restart the PM2 app only under an approved deployment window.
7. Verify Admin web and Flutter Admin read-only discovery with a lab router. Confirm company A cannot see or change company B devices.
8. Verify task queue behavior with a lab device and confirm no passwords appear in application, proxy, or ACS logs.
9. Keep PPPoE/Wi-Fi writes disabled for any model/firmware whose parameter paths have not been validated on a physical device.
10. Keep native Web Admin marked unsupported until the authenticated tunnel, single-use session ticket, same-origin proxy, SSRF controls, audit, expiry and physical-router acceptance tests are complete.

## Rollback

- Stop the new router-management UI/API from being used; do not delete router registry/audit tables as an emergency rollback.
- Restore the previous application release using the normal release procedure.
- Keep the migration tables in place unless a reviewed reverse migration is prepared. They are additive and do not alter existing billing/customer tables.
- If GenieACS becomes unavailable, the existing AmaderBill billing and MikroTik functions must continue independently; router list may show last-known database status.
- Never roll back by resetting Git on the production server or deleting untracked files.

## Physical acceptance matrix

For each exact vendor/model/hardware revision/firmware, record:
- CWMP onboarding and periodic Inform;
- model, hardware and firmware identity accuracy;
- TR-098/TR-181 parameter inventory;
- read/write behavior for PPPoE and Wi-Fi;
- behavior after WAN reconnect and router reboot;
- behavior after factory reset;
- CGNAT/public IPv4 conditions;
- tenant isolation and audit trail.

A device is not marked production-supported until these checks pass.
