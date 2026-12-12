# Full Web Admin Direct Access (design and implementation gate)

## User-visible goal

From AmaderBill Admin Panel or Flutter Admin, an authorized ISP operator selects an enrolled customer router and opens its native Web Admin interface in a short-lived, isolated browser session. The page is proxied through AmaderBill; the operator does not need to know or route to the customer's private LAN address.

This is separate from GenieACS configuration tasks. GenieACS/TR-069 exposes parameter operations, not the router's native HTTP administration website.

## Tenda F6 first compatibility target

Tenda's F6 datasheet lists Remote Web Management, and the F6 user guide describes access through the router's WAN IP and a configured port. That is a vendor feature, not a reverse tunnel: it depends on a reachable public WAN address, the feature being enabled in the router UI, and a source-IP restriction. It will not solve CGNAT/private-WAN reachability or factory-reset recovery, and it must not be enabled for all source IPs. This feature is not yet integrated into AmaderBill and has not been tested against the customer's exact F6 hardware/firmware.

References: [Tenda F6 datasheet](https://static.tenda.com.cn/tdeweb/download/F6/F6%20Datasheet.pdf), [Tenda F6 user guide](https://www.manualslib.com/manual/1805626/Tenda-F6.html).

## Network constraint

A customer router is commonly behind NAT/CGNAT. Its LAN address (for example, 192.168.1.1) is not routable from the office or the AmaderBill VPS. A public-IP port forward is not an acceptable default and must not be enabled.

A full Web Admin session therefore needs an outbound, authenticated path from the customer site to a controlled gateway. Supported transport choices, in priority order:

1. Router-native VPN client (WireGuard/OpenVPN) with an ISP-managed profile, where the exact model and firmware support it.
2. A supported OpenWrt or ISP-managed gateway/sidecar running a small tunnel agent on the customer LAN. The agent makes an outbound mutually authenticated connection and exposes only the selected router's admin origin to the gateway.
3. A vendor-specific remote-management API/tunnel, implemented and validated for that exact firmware family.

Stock firmware that supports only TR-069 cannot be assumed to support a reverse tunnel or a full native Web Admin session. No universal TP-Link/Netis/D-Link/Tenda capability exists. Auto-detection can report manufacturer/model/firmware and capability status; it cannot add missing firmware capabilities.

## Proposed session flow

1. ACS discovery/enrollment records manufacturer, product class, serial, firmware, and last inform. A capability probe marks ACS_CONFIG_ONLY, NATIVE_WEB_VIA_VPN, NATIVE_WEB_VIA_AGENT, or UNSUPPORTED.
2. A router-side VPN/agent registers using a per-device identity and mutual TLS. Device identity is bound to the already enrolled router record and company/customer. No shared fleet secret.
3. Admin clicks Direct Web Admin. Backend verifies session authentication, company ownership, customer_router_manage permission, device online heartbeat, and that the tunnel is healthy.
4. Backend issues a cryptographically random, single-use launch ticket with a very short expiry, bound to the admin, device, and target origin. Ticket is stored hashed and atomically consumed.
5. A same-origin reverse proxy maps a dedicated opaque session path to the router's private Web Admin origin over the authenticated tunnel. It must rewrite redirects/cookies safely and block requests to every other host, LAN address, and metadata endpoint.
6. Browser session is isolated per operator/device; no arbitrary URL input, no open proxy, no direct exposure of the router password, and no public inbound router port.
7. Session close/expiry revokes the tunnel route. Audit records include operator, company, customer, router, start/end, and result, but never passwords, cookies, or page bodies.

## Security requirements (must be implemented before enabling)

- mTLS identities and per-device certificate rotation/revocation.
- Short-lived, single-use launch tickets; atomic replay protection.
- Strict company/customer/device authorization on every session and proxy request.
- Fixed target origin discovered from the enrolled device; no user-supplied host/port.
- SSRF defenses: deny loopback, link-local, cloud metadata, arbitrary RFC1918 destinations, and all destinations except the device's registered admin origin.
- WebSocket support only when required by a validated model, still pinned to the same target origin.
- CSRF protections, secure HttpOnly SameSite cookies, CSP, frame restrictions, and no credential logging.
- Rate limits, concurrent-session limits, idle timeout, explicit session termination, and immutable audit events.
- No exposure of GenieACS NBI or tunnel control plane to the public Internet.
- Fail closed when the tunnel, device identity, authorization, or audit write is unavailable.

## Factory reset behavior

A factory reset commonly erases VPN/agent configuration along with ACS settings. Office-side access after reset is possible only if a separate ISP bootstrap survives reset or is restored by a reachable provisioning mechanism. Otherwise a local technician/customer must restore connectivity. Do not advertise guaranteed remote recovery.

## Model support and acceptance matrix

A model is marked Full Web Admin supported only after all of the following pass on the exact hardware revision and firmware:
- tunnel bootstrap and re-connect behind NAT/CGNAT;
- native login page and static assets load through the proxy;
- login, logout, redirects, cookies, forms, and any WebSockets work;
- no access to another LAN host or arbitrary URL is possible;
- router reboot and WAN reconnect recover the tunnel;
- reset behavior is documented and tested;
- authorization, expiry, replay, audit, and tenant-isolation tests pass.

Until then, show an honest capability state:
- ACS_CONFIG_ONLY: remote TR-069 parameters only;
- TUNNEL_OFFLINE: tunnel expected but not connected;
- NATIVE_WEB_READY: validated tunnel and native admin origin online;
- UNSUPPORTED: no safe tunnel path for this firmware.

## Delivery boundary

This document defines the required architecture and acceptance gate. It does not claim a reverse tunnel, browser proxy, router agent, or model compatibility has already been implemented. Do not expose a Direct Web Admin button as working until the end-to-end tunnel and proxy are implemented and tested against a physical router. No production VPS, firewall, DNS, database, or customer router changes are authorized by this design document.