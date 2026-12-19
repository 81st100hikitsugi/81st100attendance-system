// Firebase Cloud Messaging shares the existing root PWA worker.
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
const fcmMessaging = firebase.messaging();
fcmMessaging.onBackgroundMessage((payload) => {
  // Notification payloads are automatically displayed by the browser/FCM SDK.
  // Only render data-only messages here to avoid duplicate notifications.
  if (payload && payload.notification) return;
  const data = (payload && payload.data) || {};
  const title = data.title || "業務管理システム";
  return self.registration.showNotification(title, {
    body: data.body || "",
    data: { url: data.url || new URL("employee_notifications.html", self.registration.scope).href }
  });
});

const CACHE_NAME = "attendance-system-v94";
const FIREBASE_SDK_ASSETS = [
  "https://www.gstatic.com/firebasejs/10.7.1/firebase-app.js",
  "https://www.gstatic.com/firebasejs/10.7.1/firebase-auth.js",
  "https://www.gstatic.com/firebasejs/10.7.1/firebase-firestore.js",
  "https://www.gstatic.com/firebasejs/10.7.1/firebase-messaging.js",
  "https://www.gstatic.com/firebasejs/10.7.1/firebase-app-compat.js",
  "https://www.gstatic.com/firebasejs/10.7.1/firebase-messaging-compat.js"
];

const CORE_ASSETS = [
  "./index.html",
  "./ipad-pwa-diagnostic.html",
  "./home.html",
  "./admin_home.html",
  "./employee_home.html",
  "./employee_attendance.html",
  "./employee_shift.html",
  "./employee_history.html",
  "./employee_notifications.html",
  "./admin_shift_create.html",
  "./admin_students.html",
  "./admin_shift_attendance_all.html",
  "./admin_late_early.html",
  "./admin_notifications_create.html",
  "./tablet.html",
  "./admin_work_plans.html",
  "./wood/index.html",
  "./wood/detail.html",
  "./wood/bulk-update.html",
  "./learning/index.html",
  "./learning/subjects/subject.html",
  "./learning/admin/dictionary.html",
  "./learning/css/learning.css",
  "./learning-info-site/public/css/subject.css",
  "./learning-info-site/public/css/common.css",
  "./learning-info-site/public/css/admin.css",
  "./learning-info-site/public/css/dictionary.css",
  "./learning/js/index.js",
  "./learning/js/subject.js",
  "./learning/js/dictionary.js",
  "./manifest.json",
  "./shared/app-shell.css",
  "./shared/design-system.css",
  "./shared/app-shell.js",
  "./shared/auth.js",
  "./shared/firebase.js",
  "./shared/fcm-config.js",
  "./shared/fcm-push.js",
  "./shared/push-bridge.js",
  "./assets/icons/home.svg",
  "./assets/icons/attendance.svg",
  "./assets/icons/learning.svg",
  "./assets/icons/wood.svg"
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then(async (cache) => {
        await cache.addAll(CORE_ASSETS);
        await Promise.all(FIREBASE_SDK_ASSETS.map(async (url) => {
          try {
            const response = await fetch(url, { mode: "cors" });
            if (response.ok) await cache.put(url, response);
          } catch (error) {
            console.warn("Firebase SDK pre-cache skipped:", url, error);
          }
        }));
      })
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((cacheNames) => Promise.all(
      cacheNames
        .filter((name) => name.startsWith("attendance-system-") && name !== CACHE_NAME)
        .map((name) => caches.delete(name))
    )).then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  const isFirebaseSdk = url.origin === "https://www.gstatic.com" && url.pathname.startsWith("/firebasejs/10.7.1/");
  if (url.origin !== self.location.origin && !isFirebaseSdk) return;

  // ナビゲーションアイコンはオンライン時に最新ファイルを優先し、古い画像キャッシュを再利用しない。
  if (url.origin === self.location.origin && /\/assets\/icons\/[^/]+\.svg$/.test(url.pathname)) {
    event.respondWith(
      fetch(request, { cache: "no-store" }).then(async (response) => {
        if (response && response.ok) {
          const copy = response.clone();
          await caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
        }
        return response;
      }).catch(async () => {
        const cached = await caches.match(request, { ignoreSearch: true });
        if (cached) return cached;
        return new Response("オフラインです。アイコンを取得できませんでした。", {
          status: 503,
          headers: { "Content-Type": "text/plain; charset=utf-8" }
        });
      })
    );
    return;
  }

  // 共通ヘッダーのCSS・JavaScriptはキャッシュを即時返却し、
  // 最新版の確認・更新はバックグラウンドで行う（画面描画を通信待ちにしない）。
  if (url.origin === self.location.origin && /\/shared\/app-shell\.(css|js)$/.test(url.pathname)) {
    const cachedPromise = caches.match(request, { ignoreSearch: true });
    const refreshPromise = fetch(request, { cache: "no-store" }).then(async (response) => {
      if (response && response.ok) {
        await caches.open(CACHE_NAME).then((cache) => cache.put(new Request(url.origin + url.pathname), response.clone()));
      }
      return response;
    });
    event.waitUntil(cachedPromise.then((cached) =>
      cached ? refreshPromise.then(() => undefined).catch(() => undefined) : Promise.resolve()
    ));
    event.respondWith(cachedPromise.then((cached) => cached || refreshPromise.catch(() =>
      new Response("オフラインです。共通スタイルを取得できませんでした。", {
        status: 503,
        headers: { "Content-Type": "text/plain; charset=utf-8" }
      })
    )));
    return;
  }

  // 既に開いたことのあるHTMLはキャッシュを即時表示し、最新版の取得は裏側で行う。
  // 初回訪問でキャッシュがない場合のみネットワーク応答を待つ。
  if (request.mode === "navigate" && url.origin === self.location.origin) {
    const cachedPromise = caches.match(request, { ignoreSearch: true });
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 4000);
    const refreshPromise = fetch(request, { cache: "no-store", signal: controller.signal })
      .then(async (response) => {
        clearTimeout(timeoutId);
        if (response && response.ok) {
          await caches.open(CACHE_NAME).then((cache) => cache.put(new Request(url.origin + url.pathname), response.clone()));
        }
        return response;
      })
      .catch((error) => {
        clearTimeout(timeoutId);
        throw error;
      });
    // キャッシュがある場合はネットワーク更新を待たずに描画する。
    event.waitUntil(cachedPromise.then((cached) =>
      cached ? refreshPromise.then(() => undefined).catch(() => undefined) : Promise.resolve()
    ));
    event.respondWith(cachedPromise.then((cached) => {
      if (cached) return cached;
      return refreshPromise.catch(() => new Response(
        "オフラインです。このページはまだキャッシュされていません。", {
          status: 503,
          headers: { "Content-Type": "text/plain; charset=utf-8" }
        }
      ));
    }));
    return;
  }

  event.respondWith(
    caches.match(request).then((cached) => {
      if (cached) return cached;
      return fetch(request).then(async (response) => {
        if (response && response.ok) {
          const copy = response.clone();
          await caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
        }
        return response;
      }).catch(async () => {
        const fallback = await caches.match(request, { ignoreSearch: true });
        if (fallback) return fallback;
        return new Response("オフラインです。このページはまだキャッシュされていません。", {
          status: 503,
          headers: { "Content-Type": "text/plain; charset=utf-8" }
        });
      });
    })
  );
});
