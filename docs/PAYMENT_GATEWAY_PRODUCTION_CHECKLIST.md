# Payment Gateway Production Readiness Checklist

This checklist covers the external setup that cannot be completed from source code alone.

## 1. Keep the two payment scopes separate

Configure each scope independently from the Super Admin payment-gateway settings:

- `customer`: the selected ISP company's merchant account. Customer bill payments must use this company's credentials.
- `central`: Amader Bill's own merchant account. Software subscription payments must use only this account.

Never copy one scope's merchant credentials into the other scope.

## 2. Merchant credentials required

The application accepts these credential fields:

| Provider | Required merchant-issued fields |
| --- | --- |
| bKash | `app_key`, `app_secret`, `username`, `password` |
| Nagad | `merchantId`, `publicKey`, `privateKey`; `merchantNumber` is optional |
| SSLCommerz | `store_id`, `store_password` |
| ShurjoPay | `username`, `password`, `prefix` |

Use sandbox credentials and the provider's current merchant kit first. Do not paste secrets into GitHub, source files, issue comments, or chat. Enter them only in the authenticated Super Admin gateway configuration screen. The application stores credentials through its existing encrypted payment service and does not return secret values in the gateway list response.

### Rocket

Rocket is currently routed through SSLCommerz using the `dbblmobilebanking` method. It is not a direct DBBL merchant API implementation. It requires an approved SSLCommerz merchant account with that method enabled. Direct DBBL integration remains disabled until DBBL provides the official merchant API contract, signing/verification rules, sandbox endpoint and credentials.

## 2A. Server configuration

The payment credential encryption uses `PAYMENT_CREDENTIAL_KEY` when supplied. For a simpler first deployment, it can derive a separate encryption key from the production `SESSION_SECRET`, so a second secret is not mandatory. Keep the same key source permanently: changing or losing it makes previously encrypted merchant credentials unreadable. If this installation already has credentials encrypted with `PAYMENT_CREDENTIAL_KEY`, keep that exact value; do not remove it or switch to the fallback.

A dedicated key is recommended:

```bash
openssl rand -hex 32
```

Set `APP_BASE_URL` to the public production URL (including `https://`, no trailing slash) when possible. If omitted, the application derives the callback base URL from the HTTPS request used by the Super Admin; deployments behind a reverse proxy must configure `TRUST_PROXY=1`. The application refuses to enable a live gateway unless it can confirm a public HTTPS URL. The MySQL pool reads `DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASSWORD`, `DB_NAME`, and optional `DB_CONNECTION_LIMIT`.

Configure `PAYMENT_SMS_GATEWAY_TOKEN` only if the Android SMS inbox is enabled. Keep all secrets in the protected server environment, not in Git, source files, browser JavaScript, or the Android APK.

## 3. Android SMS forwarding device

Use an Android SMS-forwarding application that supports all of the following:

1. HTTPS POST to `/api/payment-gateway/sms/inbox`.
2. An `Authorization: Bearer <token>` request header.
3. JSON fields `device_id`, `sender`, `message`, and `received_at`.
4. Background delivery/retry when the phone temporarily loses internet.
5. Sender allow-list filters for the official bKash, Nagad and Rocket notification sender IDs.

Do not forward OTP, PIN, password, login, or authentication messages. Keep the phone locked, disable battery optimization for the forwarding app if required by its vendor, and revoke/rotate the token if the phone is lost.

Generate a random token of at least 32 characters and set it as `PAYMENT_SMS_GATEWAY_TOKEN` in the server environment. Do not put this token in a public APK, website JavaScript, or this repository.

Example request:

```http
POST /api/payment-gateway/sms/inbox
Authorization: Bearer <server-configured-token>
Content-Type: application/json
```

```json
{
  "device_id": "android-device-01",
  "sender": "bKash",
  "message": "Payment received Tk 500.00. TrxID ABC123456789",
  "received_at": "2026-11-29T10:20:00+06:00"
}
```

## 4. Database and server deployment

1. Back up the database.
2. Configure the database environment variables. Keep the same `PAYMENT_CREDENTIAL_KEY` if the installation already uses one; otherwise the production `SESSION_SECRET` can be used as the encryption-key fallback. Set `PAYMENT_SMS_GATEWAY_TOKEN` only if SMS forwarding is enabled.
3. From the project root, run `npm run migrate:payment`. This safely creates/verifies the SMS and refund tables, checks for duplicate provider references, and creates the unique provider-reference index. If historical duplicates exist, it stops without deleting or changing payment rows; reconcile those references against provider records and rerun the command.
4. Configure `APP_BASE_URL` to the public HTTPS URL when possible. If the app is behind a reverse proxy and this is omitted, set `TRUST_PROXY=1` so HTTPS callback URLs can be detected from the request.
5. Restart the Node.js application.
6. Confirm the Super Admin can open `/api/payment-gateway/review`.
7. If using SMS forwarding, send one test SMS and confirm it appears in the inbox.
8. Confirm duplicate SMS forwarding does not create duplicate inbox rows and SMS review never changes any payment ledger.
9. Run `npm run test:payment` (syntax + SMS parser + provider refund adapter tests), then the full `npm test` suite.

## 4A. Asynchronous IPN endpoints

Configure the following notification URLs in the respective merchant panels:

- SSLCommerz: `https://YOUR_PUBLIC_DOMAIN/api/payment-gateway/ipn/sslcommerz`
- ShurjoPay: `https://YOUR_PUBLIC_DOMAIN/api/payment-gateway/ipn/shurjopay`

The SSLCommerz checkout request also sends the SSLCommerz IPN URL in its `ipn_url` field. The handler accepts the merchant's `tran_id`, finds the matching local SSLCommerz transaction, and always runs the existing server-to-server transaction query and Validation API before settling it. Non-VALID notifications are acknowledged but never settle a payment. The IPN payload itself is never treated as proof of payment.

The ShurjoPay handler accepts the provider order ID, looks up the stored ShurjoPay session, and always calls the provider's Verification API before settling a payment. Keep the five-minute payment reconciliation job enabled as a fallback for missed notifications.

bKash and Nagad currently use their checkout return callbacks followed by their own server-to-server verification APIs; they are not configured here as separate asynchronous IPN listeners.

## 5. Required end-to-end acceptance tests

For each merchant scope and provider, test sandbox success, cancel, failure, timeout, amount mismatch, duplicate callback, and provider verification failure. Verify the server-side provider query—not the browser redirect or SMS—determines payment success.

For Rocket, test the SSLCommerz checkout only after the merchant confirms `dbblmobilebanking` is enabled. Do not run a live-money test until the merchant approves it.

## 6. What source code cannot complete by itself

The repository can provide the routes, review UI, parsing, migration, automated tests, and setup instructions. The following require access or decisions outside GitHub:

- Merchant account approval and sandbox/live credentials from bKash, Nagad and SSLCommerz/DBBL.
- The official DBBL Rocket API kit if direct Rocket integration is required.
- A physical Android phone, SIM receiving the payment alerts, and the selected SMS-forwarding app.
- Production database access, server environment configuration, HTTPS domain and restart/deployment access.
- Provider-side live transaction verification and merchant approval.

Never simulate these external approvals or claim a live payment test passed without the provider's real sandbox/live response.


## Built-in Android SMS forwarder

A native SMS receiver is included in `flutter/admin`. It is opt-in, requires the Android `RECEIVE_SMS` runtime permission, stores its token/config encrypted with Android Keystore, filters OTP/PIN/password/login/verification messages, and queues HTTPS forwarding through WorkManager when network connectivity is available. Configure the endpoint, server token, and actual provider sender IDs in Super Admin → Payment Gateways → Android Payment SMS Forwarder.

Use sender allow-list entries like `bKash,NAGAD,DBBL,ROCKET` for visible sender labels, or `bKash:<actual-sender-id>` / `Nagad:<actual-sender-id>` / `Rocket:<actual-sender-id>` for numeric sender IDs. Do not assume the example IDs are valid for a carrier or account.

The Flutter CI workflow builds a debug APK artifact for internal testing. Do not distribute that debug-signed APK publicly. Configure private release signing before a production release. Google Play restricts SMS permissions; private/internal distribution is the expected route unless the app is approved under the relevant policy exception.


Android app compatibility: the built-in SMS forwarder targets Android 6.0 (API 23) and newer because it requires runtime SMS permission and Android Keystore AES encryption. The server independently rejects OTP/authentication messages and rejects SMS without a recognized provider, TrxID, and positive amount.


## Server command examples (run on the VPS, not in GitHub)

Generate a strong token without printing it into source control:

```bash
openssl rand -hex 32
```

Set the generated value as `PAYMENT_SMS_GATEWAY_TOKEN` in the Node.js service's protected environment (for example, the service manager environment or a server-only `.env` file excluded from Git). Restart the Node.js service after changing it. Paste the same token into the Android app's SMS Forwarder settings. Never commit the token.

After taking a database backup, apply the migration from the project root:

```bash
mysql -u <database_user> -p <database_name> < database/migrations/20261129_payment_sms_inbox.sql
```

Verify the table exists before enabling the Android forwarder. The CI debug APK is an internal test build; production distribution requires private release signing and the organization's Android SMS-permission distribution decision.

## 7. Transaction-reference idempotency migration

Before enabling provider payments on an existing database, run:

```sql
SELECT gateway, gateway_transaction_id, COUNT(*) AS copies
FROM payment_transactions
WHERE gateway_transaction_id IS NOT NULL
  AND gateway_transaction_id <> ''
GROUP BY gateway, gateway_transaction_id
HAVING COUNT(*) > 1;
```

Resolve any duplicate references against the provider portal without deleting payment history. Then apply `database/migrations/20261130_payment_gateway_reference_unique.sql`. This unique key makes the existing duplicate-reference protection effective at the database level, including concurrent callbacks.

## 8. Refunds, reversals and disputes

The Super Admin Payment Review page now includes a full-refund request and provider-status reconciliation workflow for **bKash and SSLCommerz**. It records each refund in `payment_refunds`, calls the provider API, and does not treat provider acceptance as final refund settlement. Apply `database/migrations/20261129_payment_refunds.sql` before using it.

- bKash: server-side refund and refund-status endpoints are used with the original payment ID and provider transaction ID.
- SSLCommerz: the refund API is initiated with the bank transaction ID and a unique refund transaction ID; the refund reference is queried until the provider reports `refunded`.
- The background reconciliation worker also polls processing refunds every five minutes; the Super Admin can trigger a manual status check from Payment Review.
- SaaS registration/monthly subscription: after provider confirmation, the related SaaS payment is marked refunded and the matching billing/invoice is reopened. A newer paid billing period blocks automatic reversal and sends the case to review.
- Customer recharge: provider refund may be confirmed, but the case remains `needs_review`; the current recharge ledger stores pre-payment snapshots but does not provide a safe general-purpose reversal when later billing activity may have changed the customer balance. An authorized operator must reconcile the customer balance, billing cycle and bill report before resolving it.
- Nagad and ShurjoPay automated refunds are not enabled because a verified supported merchant refund contract has not been established. Process them through the provider portal and retain the provider reference/evidence.
- Partial refunds are not enabled; this workflow only requests the full original amount. Chargebacks/disputes remain a manual provider-portal workflow and must be recorded/reconciled by finance.

The Payment Review **Resolve** action remains an acknowledgement note only. It does not issue a provider refund or change a ledger. Never describe a transaction as refunded until provider status and the corresponding accounting reversal are both confirmed.

## 8A. Subscription renewal model

The current SaaS flow generates recurring billing records/invoices and sends the ISP Admin to a user-initiated online checkout. It does **not** silently debit a saved wallet/card or create an automatic recurring mandate. Do not describe it as automatic auto-renewal. True auto-debit requires a provider-approved mandate/agreement product, explicit customer consent, token/mandate lifecycle handling, cancellation and retry rules, and sandbox certification. The current yearly pricing rule is not consumed by the billing cycle; do not advertise yearly subscriptions until annual invoice generation, due-date/expiry handling and proration are implemented.

## 9. Live readiness gate

Do not switch a gateway to live merely because the checkout page opens. For each central and ISP merchant scope, complete and retain evidence for success, cancel, decline, timeout, callback replay, duplicate provider reference, wrong amount, wrong currency, wrong merchant/order, delayed callback, reconciliation recovery and settlement ledger checks. Keep demo mode disabled in production. Rotate any credential or SMS token that has ever been disclosed outside the protected server environment.
