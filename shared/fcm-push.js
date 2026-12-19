import { getMessaging, getToken, isSupported } from "https://www.gstatic.com/firebasejs/10.7.1/firebase-messaging.js";
import { collection, deleteDoc, doc, getDocs, serverTimestamp, setDoc } from "https://www.gstatic.com/firebasejs/10.7.1/firebase-firestore.js";
import { app, db } from "./firebase.js";
import { FCM_VAPID_PUBLIC_KEY } from "./fcm-config.js";

const INSTALLATION_ID_KEY = "attendanceSystemFcmInstallationId";

function hasVapidKey() {
  return Boolean(FCM_VAPID_PUBLIC_KEY) &&
    !FCM_VAPID_PUBLIC_KEY.startsWith("REPLACE_WITH_");
}

function getInstallationId() {
  try {
    let id = localStorage.getItem(INSTALLATION_ID_KEY);
    if (!id) {
      id = crypto.randomUUID();
      localStorage.setItem(INSTALLATION_ID_KEY, id);
    }
    return id;
  } catch (_) {
    return crypto.randomUUID();
  }
}

async function getCurrentRegistrationToken() {
  if (!hasVapidKey()) throw new Error("FCM_VAPID_KEY_NOT_CONFIGURED");
  if (!("serviceWorker" in navigator) || !("Notification" in window)) {
    throw new Error("FCM_BROWSER_UNSUPPORTED");
  }
  if (!(await isSupported())) throw new Error("FCM_BROWSER_UNSUPPORTED");

  // Keep push handling in a dedicated worker so the existing offline/cache worker
  // is not made dependent on downloading the FCM SDK during its startup.
  const workerUrl = new URL("../push/fcm/firebase-messaging-sw.js", import.meta.url);
  const scopeUrl = new URL("../push/fcm/", import.meta.url);
  const registration = await navigator.serviceWorker.register(workerUrl.href, {
    scope: scopeUrl.pathname
  });
  const candidate = registration.installing || registration.waiting;
  if (candidate && registration.active?.state !== "activated") {
    await new Promise((resolve, reject) => {
      const onStateChange = () => {
        if (candidate.state === "activated") {
          candidate.removeEventListener("statechange", onStateChange);
          resolve();
        } else if (candidate.state === "redundant") {
          candidate.removeEventListener("statechange", onStateChange);
          reject(new Error("FCM_SERVICE_WORKER_INSTALL_FAILED"));
        }
      };
      candidate.addEventListener("statechange", onStateChange);
      onStateChange();
    });
  }
  if (!registration.active) throw new Error("FCM_SERVICE_WORKER_NOT_ACTIVE");

  const messaging = getMessaging(app);
  const token = await getToken(messaging, {
    vapidKey: FCM_VAPID_PUBLIC_KEY,
    serviceWorkerRegistration: registration
  });
  if (!token) throw new Error("FCM_REGISTRATION_TOKEN_EMPTY");
  return token;
}

async function saveToken(uid, token) {
  const installationId = getInstallationId();
  await setDoc(doc(db, "students", uid, "pushTokens", installationId), {
    token,
    updatedAt: serverTimestamp()
  }, { merge: true });
}

export async function enableFcmForUser(uid) {
  if (!uid) throw new Error("LOGIN_REQUIRED");
  if (!hasVapidKey()) return { enabled: false, reason: "configuration_missing" };
  if (!("Notification" in window)) throw new Error("FCM_BROWSER_UNSUPPORTED");

  // Request permission immediately from the explicit button action.
  const permission = await Notification.requestPermission();
  if (permission !== "granted") return { enabled: false, reason: "permission_not_granted" };

  const token = await getCurrentRegistrationToken();
  await saveToken(uid, token);
  return { enabled: true };
}

export async function syncFcmUser(uid) {
  if (!uid) return { enabled: false, reason: "login_required" };
  if (!hasVapidKey()) return { enabled: false, reason: "configuration_missing" };
  if (!("Notification" in window) || Notification.permission !== "granted") {
    return { enabled: false, reason: "permission_not_granted" };
  }
  try {
    const token = await getCurrentRegistrationToken();
    await saveToken(uid, token);
    return { enabled: true };
  } catch (error) {
    console.warn("FCM端末登録を同期できませんでした。", error);
    return { enabled: false, reason: "registration_failed" };
  }
}

export async function removeFcmTokenForUser(uid) {
  if (!uid) return false;
  try {
    const installationId = localStorage.getItem(INSTALLATION_ID_KEY);
    if (!installationId) return false;
    await deleteDoc(doc(db, "students", uid, "pushTokens", installationId));
    return true;
  } catch (error) {
    // Logout must still complete while offline; a later login can refresh the token.
    console.warn("FCM端末登録の解除を確認できませんでした。", error);
    return false;
  }
}


// Read-only diagnostic: report only whether this user's token documents exist.
// Never return or log the FCM registration token itself.
export async function inspectFcmRegistration(uid) {
  if (!uid) return { ok: false, reason: "login_required" };
  try {
    const snapshot = await getDocs(collection(db, "students", uid, "pushTokens"));
    const latest = snapshot.docs
      .map((entry) => entry.data()?.updatedAt)
      .filter((value) => value && typeof value.toMillis === "function")
      .sort((a, b) => b.toMillis() - a.toMillis())[0] || null;
    return {
      ok: true,
      count: snapshot.size,
      latestUpdatedAt: latest ? latest.toMillis() : null
    };
  } catch (error) {
    console.warn("FCM登録情報の読み取り診断に失敗しました。", error?.code || "unknown");
    return { ok: false, reason: error?.code || "read_failed" };
  }
}
