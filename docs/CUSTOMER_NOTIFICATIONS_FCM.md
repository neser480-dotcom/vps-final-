# AmaderBill Customer Push Notifications

## Server
Install dependencies with `npm install`. Apply `database/customer-notification-system.sql` once to the application database.

Set these server environment variables (never commit the service-account JSON):
- `FIREBASE_PROJECT_ID` (optional when the service account JSON includes `project_id`).
- `FIREBASE_SERVICE_ACCOUNT_JSON`: the complete Firebase Admin service-account JSON on one line, or set `GOOGLE_APPLICATION_CREDENTIALS` to a protected server-side JSON file path.
- `FIREBASE_WEB_API_KEY`
- `FIREBASE_WEB_AUTH_DOMAIN`
- `FIREBASE_WEB_PROJECT_ID`
- `FIREBASE_WEB_STORAGE_BUCKET`
- `FIREBASE_WEB_MESSAGING_SENDER_ID`
- `FIREBASE_WEB_APP_ID`
- `FIREBASE_WEB_VAPID_KEY`

The web config values are public Firebase client configuration. Enable the Firebase Cloud Messaging HTTP v1 API in the Firebase/Google Cloud project. The Admin service-account private key is secret and must remain on the server.

## Android customer app
Create/register an Android app in the same Firebase project using application ID `com.example.netfi_client`. Download its `google-services.json` and place it at `flutter/customer/android/app/google-services.json`. The Android Gradle project applies the Google Services plugin and FlutterFire initializes from the generated native Android options. Run `flutter pub get` in `flutter/customer` before building. The `google-services.json` file contains client configuration, not the Admin service-account private key; never put the Admin private key in the app or repository.

## Web customer portal
Use HTTPS on the customer portal domain. The browser asks permission only after the customer taps the notification bell. The service worker handles background push notifications.

## Reminder behavior
- A customer with negative `customers.balance` and a `promise_date` (or `billing_cycle` fallback) gets a pre-due reminder the configured number of days before.
- If still unpaid after the promise date, reminders repeat at the configured interval.
- Each customer receives at most one reminder for a given reminder date.
- Once the balance is no longer negative, no further due reminder is queued.
- Defaults: 3 days before; 09:00 Bangladesh time; every 1 day after overdue. Company admins can change the lead time, daily send time and repeat interval at `/customer-notifications`.
