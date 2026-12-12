# Universal Customer Router Management (ACS foundation)

This module is separate from the existing MikroTik RouterOS integration. It adds a server-side GenieACS NBI adapter for TR-069/CWMP customer-premises equipment (CPE): device identity discovery, manufacturer/model normalization, and a restricted set of PPPoE/Wi-Fi parameter writes.

## Compatibility and factory-reset limitation

There is no universal management protocol implemented by every TP-Link, Netis, D-Link, or Tenda model. A device is remotely manageable only if its firmware supports TR-069/CWMP (or another separately implemented protocol), has the correct ACS URL and credentials, and can reach the ACS. Auto-detection reads the identity reported by the device; it cannot make a non-TR-069 device manageable.

Factory reset recovery is conditional. Reset may erase PPPoE credentials and the ACS URL/credentials/inform settings. If the CPE cannot reach the ACS after reset, the ACS cannot send it new settings. Unattended recovery requires a proven vendor/ISP bootstrap that survives or restores reset defaults, or another independent provisioning path. Test each exact firmware family before promising automatic recovery.

## Online router management

- The Admin Panel and Flutter Admin show the server-calculated ACS online state. A CPE is considered recently online when its last CWMP Inform was received within 10 minutes; missing, invalid, or future timestamps are shown as unknown.
- PPPoE and Wi-Fi writes are accepted only for recently online ACS devices. The API reads the current device data model and selects an existing TR-181 or TR-098 parameter path, including dynamically numbered interface/Wi-Fi instances. It does not assume that every model uses instance 1.
- Parameter paths are discovered from the ACS response. If the device does not report a supported writable parameter, the operation is rejected rather than guessing a path. A queued task is not proof that the router applied the setting; verify task completion and test the exact firmware before enabling the feature for customers.

## Security boundary

The GenieACS NBI is unauthenticated by design in the standard deployment. Keep it bound to loopback (default URL is http://127.0.0.1:7557). Never expose port 7557 publicly. A remote NBI is accepted by this adapter only with HTTPS and GENIEACS_NBI_ALLOW_REMOTE=true, and must additionally be protected by a trusted private network and authenticated reverse proxy.

The AmaderBill API must enforce authentication, company/customer ownership, explicit device enrollment, role permissions, rate limits, and audit logging before calling this adapter. Do not log PPPoE or Wi-Fi passwords.

## Implemented in this branch

- A tenant-scoped registry migration: `database/migrations/20261212_customer_router_acs.sql`.
- Session-authenticated web API mounted at `/api/customer-routers`, with the Admin Panel console at `/customer-routers`.
- Admin-app bearer API and Flutter Admin screen mounted under `/api/mobile/admin/routers`.
- Customer-app bearer APIs expose only the logged-in customer's linked CPE, require explicit consent before Wi-Fi updates, and allow consent revocation.
- Device discovery and initial enrollment are Super Admin-only. This is intentional: unassigned ACS devices are global inventory and must not be exposed to one ISP or claimed by another ISP without a trusted provisioning/pairing process.
- Company admins can list only their company's enrolled devices, queue allow-listed PPPoE/Wi-Fi changes, request a refresh, and view task audit history. A dedicated `customer_router_manage` permission gates write operations.
- Customer App users can view their own linked CPE and, after explicit consent, queue Wi-Fi SSID/password changes. Customer credentials and cross-customer device IDs are not exposed.

## Remaining before production

1. Deploy GenieACS CWMP/NBI/File Server and MongoDB; expose only the TLS-protected CWMP endpoint publicly and keep NBI private.
2. Finish visual QA and run the full Admin/Customer app tests; validate API permissions with representative admin, manager, and customer accounts.
3. Add model-specific TR-181 capability discovery and map supported parameter paths before enabling a device family.
4. Integrate PPPoE credential retrieval through the existing customer/billing domain; do not persist credentials in this registry.
5. Discover each device's actual data model and writable parameters before enabling controls; TR-098/TR-181 paths and instance numbers vary by firmware.
6. Add trusted ISP-side enrollment/pairing and GenieACS tenant tags before allowing company admins to discover or enroll devices themselves.
7. Validate factory-reset bootstrap on lab devices from each exact firmware family.

## Environment

- GENIEACS_NBI_URL: optional; defaults to http://127.0.0.1:7557.
- GENIEACS_NBI_TIMEOUT_MS: optional; defaults to 8000; range 1000–60000.
- GENIEACS_NBI_ALLOW_REMOTE: optional; set true only for a private trusted path protected by HTTPS and authentication.

Adding this adapter does not change production services, firewall, DNS, database, or customer routers. ACS installation and enrollment are separate deployment steps.
