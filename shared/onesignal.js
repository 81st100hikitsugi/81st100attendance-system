const ONESIGNAL_APP_ID = "138101b2-b43c-4284-ad07-3a1041060b4d";
const SDK_URL = "https://cdn.onesignal.com/sdks/web/v16/OneSignalSDK.page.js";

let oneSignalPromise = null;

function loadOneSignal() {
  if (oneSignalPromise) return oneSignalPromise;

  // Once OneSignal.init() has started, do not start a second init in this
  // page if the first attempt times out or rejects. Its internal side effects
  // cannot be cancelled safely; a page reload is the clean retry boundary.
  let initStarted = false;
  oneSignalPromise = new Promise((resolve, reject) => {
    if (!window.isSecureContext) {
      reject(new Error("OneSignal requires a secure context."));
      return;
    }

    let settled = false;
    const finish = (callback, value) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(initTimeout);
      callback(value);
    };
    const initTimeout = window.setTimeout(() => {
      finish(reject, new Error("OneSignal initialization timed out."));
    }, 15000);

    const appRoot = new URL("../", import.meta.url);
    const workerPath = new URL("push/onesignal/OneSignalSDKWorker.js", appRoot);
    const workerScope = new URL("push/onesignal/", appRoot);

    window.OneSignalDeferred = window.OneSignalDeferred || [];
    window.OneSignalDeferred.push(async (OneSignal) => {
      // If this attempt already timed out, do not run a late init in parallel
      // with a later retry. The retry has its own queued callback.
      if (settled || initStarted) return;
      initStarted = true;
      try {
        await OneSignal.init({
          appId: ONESIGNAL_APP_ID,
          serviceWorkerPath: workerPath.pathname,
          serviceWorkerParam: { scope: workerScope.pathname }
        });
        finish(resolve, OneSignal);
      } catch (error) {
        finish(reject, error);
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
        finish(reject, new Error("OneSignal SDK could not be loaded."));
      };
      document.head.append(script);
    }
  });

  // Prevent an unavailable third-party SDK from creating an unhandled rejection
  // when a page only needs Firebase notifications.
  oneSignalPromise.catch(() => {
    // Retry only if init never began (for example, the SDK script failed).
    // If init began, keep the rejected promise to prevent parallel init calls.
    if (!initStarted) oneSignalPromise = null;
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
      return true;
    }
    // Clear a previously linked account when this browser is now signed in
    // as a user who has not opted in on this device.
    await OneSignal.logout();
    return false;
  } catch (error) {
    console.warn("OneSignalの初期化・ユーザー同期をスキップしました。", error);
    return false;
  }
}

export async function enableOneSignalForUser(uid) {
  if (!uid) throw new Error("ログイン状態を確認できません。");
  const OneSignal = await loadOneSignal();

  // Browser permission and OneSignal subscription are separate states.
  // Request permission only from this explicit user action, then opt in.
  await OneSignal.Notifications.requestPermission();
  if (OneSignal.Notifications.permissionNative !== "granted") {
    return { enabled: false, reason: "permission_not_granted" };
  }

  await OneSignal.User.PushSubscription.optIn();
  if (OneSignal.User?.PushSubscription?.optedIn !== true) {
    return { enabled: false, reason: "subscription_not_active" };
  }

  await OneSignal.login(uid);
  return { enabled: true };
}

export async function logoutOneSignal() {
  try {
    // SDKは通常ページでは読み込まないため、ログアウト時に必要な場合だけ初期化する。
    const OneSignal = await loadOneSignal();
    await OneSignal.logout();
  } catch (error) {
    console.warn("OneSignalのログアウト解除を確認できませんでした。", error);
  }
}
