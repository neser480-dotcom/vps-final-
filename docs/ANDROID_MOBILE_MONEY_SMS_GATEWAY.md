# Android Mobile Money SMS Gateway

## Endpoint
POST /api/payment-gateway/sms/inbox

Headers: Authorization: Bearer <PAYMENT_SMS_GATEWAY_TOKEN>, Content-Type: application/json

JSON body:
    {"device_id":"android-device-01","sender":"bKash","message":"Payment received Tk 500.00. TrxID ABC123456789","received_at":"2026-11-29T10:20:00+06:00"}

Set PAYMENT_SMS_GATEWAY_TOKEN to a random secret of at least 32 characters on the server. Never embed it in a public APK or website. Use HTTPS.

## Safety
- SMS is untrusted and may be spoofed. It is stored in payment_sms_inbox and matched only to recent pending transactions by amount.
- SMS NEVER marks a payment paid, credits a customer, or settles a subscription.
- An administrator must verify the transaction in the provider merchant portal or bank statement.
- Duplicate messages are idempotent. Do not forward OTPs, PINs, passwords, or authentication messages.

## Database
Apply database/migrations/20261129_payment_sms_inbox.sql once.

## Android device
Configure an Android SMS-forwarding app to POST sender, message text, device ID and received timestamp to the endpoint. Keep the bearer token private and rotate it if the device is lost. Configure sender filters on the device to exclude authentication messages.

## Provider readiness
bKash and Nagad provider adapters already exist and require provider-issued credentials and sandbox certification. The existing payment controller maps Rocket to the SSLCommerz provider using its DBBL mobile-banking method (`dbblmobilebanking`). This is an aggregator checkout route, not a direct DBBL Rocket API. It can only be used if the ISP's SSLCommerz merchant account is approved and that payment method is enabled by SSLCommerz. The standalone Rocket adapter intentionally refuses direct API calls until DBBL supplies an official integration contract and credentials. Never treat SMS as provider verification.

## Super Admin review screen
Open `/api/payment-gateway/review` as Super Admin. The page includes the existing gateway-payment review table and the Android SMS Inbox. SMS endpoints:
- `GET /api/payment-gateway/sms/list?filter=pending|reviewed|rejected|all`
- `POST /api/payment-gateway/sms/review` with `{ "id": 1, "action": "reviewed", "note": "Verified in provider portal" }`

Both endpoints require a logged-in Super Admin. POST requires the existing session CSRF token. Review actions only mark an inbox item reviewed/rejected; they do not settle a payment or update any billing ledger.


## Built-in Android app forwarding (Flutter Admin)

The repository's existing `flutter/admin` Android app now includes an opt-in SMS Forwarder card under Super Admin → Payment Gateways.

1. Build/install the Admin Android app (debug APK is produced by the Flutter Android GitHub Actions workflow).
2. Open Payment Gateways → Android Payment SMS Forwarder.
3. Set the HTTPS inbox endpoint and the same server-side `PAYMENT_SMS_GATEWAY_TOKEN`.
4. Set sender allow-list entries. Use visible sender names such as `bKash,NAGAD,DBBL,ROCKET`, or map numeric sender IDs as `bKash:<actual-sender-id>,Nagad:<actual-sender-id>,Rocket:<actual-sender-id>`. Replace the examples with the actual sender IDs shown on the SIM; do not assume a shortcode.
5. Grant Android's SMS permission and explicitly enable forwarding.
6. Test with a genuine low-value provider notification and confirm it appears in the Super Admin SMS Inbox.

The app uses Android Keystore AES-GCM encryption for the saved endpoint/token and WorkManager with network constraints/retries. The receiver only forwards allow-listed, recognizable mobile-money messages containing both an amount and a TrxID. OTP/PIN/password/login/verification messages are filtered out. SMS remains untrusted evidence and never settles a payment.

### Android distribution note

Android SMS permissions are restricted by Google Play policy. This feature is intended for a privately managed/internal APK unless the app qualifies for and receives the relevant Play policy exception. A release APK must be signed with the owner's private release key; the CI debug APK is for internal testing only.


Android app compatibility: the built-in SMS forwarder targets Android 6.0 (API 23) and newer because it requires runtime SMS permission and Android Keystore AES encryption. The server independently rejects OTP/authentication messages and rejects SMS without a recognized provider, TrxID, and positive amount.
