/* Firebase Cloud Messaging worker, isolated from the root offline PWA worker. */
// Register click handling before Firebase Messaging, as required by the FCM web SDK.
self.addEventListener("notificationclick", (event) => {
  const targetUrl = event.notification?.data?.url ||
    "https://81st100hikitsugi.github.io/81st100attendance-system/employee_notifications.html";
  event.notification.close();
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    for (const client of windows) {
      if (client.url === targetUrl && "focus" in client) return client.focus();
    }
    return self.clients.openWindow(targetUrl);
  })());
});

importScripts(
  "https://www.gstatic.com/firebasejs/10.7.1/firebase-app-compat.js",
  "https://www.gstatic.com/firebasejs/10.7.1/firebase-messaging-compat.js"
);

firebase.initializeApp({
  apiKey: "AIzaSyDtBjVT9p1JlwLZhKRLzq5secW2YyD1U0U",
  authDomain: "attendance-system-eb7d1.firebaseapp.com",
  projectId: "attendance-system-eb7d1",
  storageBucket: "attendance-system-eb7d1.firebasestorage.app",
  messagingSenderId: "803269635846",
  appId: "1:803269635846:web:6e12018f4b2db2c0747887"
});

const messaging = firebase.messaging();
messaging.onBackgroundMessage((payload) => {
  // Notification payloads are displayed automatically by the browser/FCM SDK.
  // Only render data-only messages here to avoid duplicate alerts.
  if (payload && payload.notification) return;
  const data = (payload && payload.data) || {};
  const title = data.title || "業務管理システム";
  return self.registration.showNotification(title, {
    body: data.body || "",
    data: {
      url: data.url || "https://81st100hikitsugi.github.io/81st100attendance-system/employee_notifications.html"
    }
  });
});
