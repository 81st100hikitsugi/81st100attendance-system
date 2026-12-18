const ONESIGNAL_APP_ID = "138101b2-b43c-4284-ad07-3a1041060b4d";
const SDK_URL = "https://cdn.onesignal.com/sdks/web/v16/OneSignalSDK.page.js";

let oneSignalPromise = null;
const LINKED_MARKER = "onesignal-user-linked";

function hasLinkedMarker() {
  try { return localStorage.getItem(LINKED_MARKER) === "1"; }
  catch (_) { return false; }
}

function setLinkedMarker(value) {
  try {
    if (value) localStorage.setItem(LINKED_MARKER, "1");
    else localStorage.removeItem(LINKED_MARKER);
  } catch (_) { /* Storage may be unavailable; SDK operations still proceed. */ }
}

function loadOneSignal() {
  if (oneSignalPromise) return oneSignalPromise;

  oneSignalPromise = new Promise((resolve, reject) => {
    if (!window.isSecureContext) {
      reject(new Error("OneSignal requires a secure context."));
      return;
    }

    const appRoot = new URL("../", import.meta.url);
    const workerPath = new URL("push/onesignal/OneSignalSDKWorker.js", appRoot);
    const workerScope = new URL("push/onesignal/", appRoot);

    window.OneSignalDeferred = window.OneSignalDeferred || [];
    window.OneSignalDeferred.push(async (OneSignal) => {
      try {
        await OneSignal.init({
          appId: ONESIGNAL_APP_ID,
          serviceWorkerPath: workerPath.pathname,
          serviceWorkerParam: { scope: workerScope.pathname }
        });
        resolve(OneSignal);
      } catch (error) {
        reject(error);
      }
    });

    const existing = document.querySelector('script[data-onesignal-page-sdk="true"]');
    if (!existing) {
      const script = document.createElement("script");
      script.src = SDK_URL;
      script.async = true;
      script.dataset.onesignalPageSdk = "true";
      script.onerror = () => {
        script.remove();
        reject(new Error("OneSignal SDK could not be loaded."));
      };
      document.head.append(script);
    }
  });

  // Prevent an unavailable third-party SDK from creating an unhandled rejection
  // when a page only needs Firebase notifications.
  oneSignalPromise.catch(() => {
    oneSignalPromise = null;
  });
  return oneSignalPromise;
}

export async function prepareOneSignal() {
  try {
    await loadOneSignal();
    return true;
  } catch (error) {
    console.warn("OneSignalを初期化できませんでした。", error);
    return false;
  }
}

export async function syncOneSignalUser(uid) {
  if (!uid) return false;
  try {
    const OneSignal = await loadOneSignal();
    if (OneSignal.User?.PushSubscription?.optedIn === true) {
      await OneSignal.login(uid);
      setLinkedMarker(true);
      return true;
    }
    // Clear a previously linked account when this browser is now signed in
    // as a user who has not opted in on this device.
    if (hasLinkedMarker()) await OneSignal.logout();
    setLinkedMarker(false);
    return false;
  } catch (error) {
    console.warn("OneSignalの初期化・ユーザー同期をスキップしました。", error);
    return false;
  }
}

export async function enableOneSignalForUser(uid) {
  if (!uid) throw new Error("ログイン状態を確認できません。");
  const OneSignal = await loadOneSignal();
  await OneSignal.Notifications.requestPermission();
  if (OneSignal.User?.PushSubscription?.optedIn !== true) {
    return { enabled: false, reason: "not_opted_in" };
  }
  await OneSignal.login(uid);
  setLinkedMarker(true);
  return { enabled: true };
}

export async function logoutOneSignal() {
  if (!hasLinkedMarker()) return;
  try {
    // SDKは通常ページでは読み込まないため、ログアウト時に必要な場合だけ初期化する。
    const OneSignal = await loadOneSignal();
    await OneSignal.logout();
    setLinkedMarker(false);
  } catch (error) {
    console.warn("OneSignalのログアウト解除を確認できませんでした。", error);
  }
}
