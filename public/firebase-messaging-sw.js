importScripts("https://www.gstatic.com/firebasejs/10.14.1/firebase-app-compat.js");
importScripts("https://www.gstatic.com/firebasejs/10.14.1/firebase-messaging-compat.js");
importScripts("/api/customer-notifications/public/firebase-config.js");

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", event => event.waitUntil(self.clients.claim()));

const firebaseSetup = self.__AMADERBILL_FIREBASE_CONFIG__;
if (firebaseSetup && firebaseSetup.configured && self.firebase) {
  const firebaseConfig = { ...firebaseSetup.config };
  delete firebaseConfig.vapidKey;
  if (!firebase.apps.length) firebase.initializeApp(firebaseConfig);
  const messaging = firebase.messaging();
  messaging.onBackgroundMessage(payload => {
    // FCM automatically displays notification payloads in the background.
    // Show a custom notification only for data-only messages.
    if (payload.notification) return;
    const data = payload.data || {};
    self.registration.showNotification(data.title || "AmaderBill", {
      body: data.body || "",
      icon: "/favicon.ico",
      data: { url: "/customer-portal" }
    });
  });
}

self.addEventListener("notificationclick", event => {
  event.notification.close();
  const target = event.notification.data && event.notification.data.url || "/customer-portal";
  event.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(windows => {
    for (const client of windows) {
      if ("focus" in client) {
        client.navigate(target);
        return client.focus();
      }
    }
    return self.clients.openWindow(target);
  }));
});
