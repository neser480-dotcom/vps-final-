# Universal Customer Router Management (ACS foundation)

This module is separate from the existing MikroTik RouterOS integration. It adds a server-side GenieACS NBI adapter for TR-069/CWMP customer-premises equipment (CPE): device identity discovery, manufacturer/model normalization, and a restricted set of PPPoE/Wi-Fi parameter writes.

## Compatibility and factory-reset limitation

There is no universal management protocol implemented by every TP-Link, Netis, D-Link, or Tenda model. A device is remotely manageable only if its firmware supports TR-069/CWMP (or another separately implemented protocol), has the correct ACS URL and credentials, and can reach the ACS. Auto-detection reads the identity reported by the device; it cannot make a non-TR-069 device manageable.

Factory reset recovery is conditional. Reset may erase PPPoE credentials and the ACS URL/credentials/inform settings. If the CPE cannot reach the ACS after reset, the ACS cannot send it new settings. Unattended recovery requires a proven vendor/ISP bootstrap that survives or restores reset defaults, or another independent provisioning path. Test each exact firmware family before promising automatic recovery.

## Security boundary

The GenieACS NBI is unauthenticated by design in the standard deployment. Keep it bound to loopback (default URL is http://127.0.0.1:7557). Never expose port 7557 publicly. A remote NBI is accepted by this adapter only with HTTPS and GENIEACS_NBI_ALLOW_REMOTE=true, and must additionally be protected by a trusted private network and authenticated reverse proxy.

The AmaderBill API must enforce authentication, company/customer ownership, explicit device enrollment, role permissions, rate limits, and audit logging before calling this adapter. Do not log PPPoE or Wi-Fi passwords.

## Required follow-up stages

1. Deploy GenieACS CWMP/NBI/File Server and MongoDB; expose only the TLS-protected CWMP endpoint publicly and keep NBI private.
2. Add a tenant-scoped CPE registry binding OUI/product class/serial/MAC to exactly one company and customer.
3. Integrate PPPoE credential retrieval through the existing customer/billing domain, with encryption at rest if credentials are separately stored.
4. Discover each device's actual data model and writable parameters before enabling controls; TR-098/TR-181 paths and instance numbers vary by firmware.
5. Add Admin Panel and Customer App APIs/screens with tenant isolation and audit logs.
6. Validate factory-reset bootstrap on lab devices from each exact firmware family.

## Environment

- GENIEACS_NBI_URL: optional; defaults to http://127.0.0.1:7557.
- GENIEACS_NBI_TIMEOUT_MS: optional; defaults to 8000; range 1000–60000.
- GENIEACS_NBI_ALLOW_REMOTE: optional; set true only for a private trusted path protected by HTTPS and authentication.

Adding this adapter does not change production services, firewall, DNS, database, or customer routers. ACS installation and enrollment are separate deployment steps.
