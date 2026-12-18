/**
 * OneSignal Push Sender for Google Apps Script (preparation draft).
 * requestId must be one stable UUIDv4 per logical send and reused for retries.
 * Required Script Properties:
 * FIREBASE_API_KEY, FIREBASE_PROJECT_ID, ONESIGNAL_APP_ID, ONESIGNAL_REST_API_KEY
 *
 * Do not deploy until the test checklist in docs/apps-script-push-setup.md is complete.
 */
const APP_ORIGIN = "https://81st100hikitsugi.github.io";
const MAX_TITLE_LENGTH = 80;
const MAX_MESSAGE_LENGTH = 500;
const MAX_REQUEST_LENGTH = 10000;

function doPost(e) {
  let result;
  try {
    const raw = e && e.parameter && e.parameter.payload;
    if (!raw) throw new Error("REQUEST_MISSING");
    if (String(raw).length > MAX_REQUEST_LENGTH) throw new Error("REQUEST_TOO_LARGE");
    let request;
    try {
      request = JSON.parse(raw);
    } catch (_) {
      throw new Error("INVALID_JSON");
    }
    if (!request || typeof request !== "object" || Array.isArray(request)) throw new Error("INVALID_REQUEST");
    result = sendForVerifiedAdmin_(request);
  } catch (error) {
    console.error("Push request failed:", safeErrorCode_(error));
    result = { ok: false, code: safeErrorCode_(error) };
  }
  return createParentResponse_(result);
}

function sendForVerifiedAdmin_(request) {
  const props = PropertiesService.getScriptProperties();
  const apiKey = requiredProperty_(props, "FIREBASE_API_KEY");
  const projectId = requiredProperty_(props, "FIREBASE_PROJECT_ID");
  const oneSignalAppId = requiredProperty_(props, "ONESIGNAL_APP_ID");
  const oneSignalKey = requiredProperty_(props, "ONESIGNAL_REST_API_KEY");

  const idToken = String(request.idToken || "");
  const targetUid = String(request.targetUid || "");
  const title = String(request.title || "").trim();
  const message = String(request.message || "").trim();
  const requestId = String(request.requestId || "");

  if (!idToken || idToken.length > 5000) throw new Error("AUTH_REQUIRED");
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(targetUid)) throw new Error("INVALID_TARGET");
  if (!title || title.length > MAX_TITLE_LENGTH) throw new Error("INVALID_TITLE");
  if (!message || message.length > MAX_MESSAGE_LENGTH) throw new Error("INVALID_MESSAGE");
  // OneSignal requires UUIDv4. The caller must reuse this ID for retries of the same logical send.
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(requestId)) {
    throw new Error("INVALID_REQUEST_ID");
  }

  const authResponse = UrlFetchApp.fetch(
    "https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=" + encodeURIComponent(apiKey),
    { method: "post", contentType: "application/json",
      payload: JSON.stringify({ idToken: idToken }), muteHttpExceptions: true }
  );
  if (authResponse.getResponseCode() !== 200) throw new Error("AUTH_INVALID");
  const users = (JSON.parse(authResponse.getContentText()).users || []);
  if (users.length !== 1 || !users[0].localId) throw new Error("AUTH_INVALID");
  if (users[0].disabled === true) throw new Error("ACCOUNT_DISABLED");
  const adminUid = String(users[0].localId);

  // Firestore Rules authorize the caller's own profile read and admin access to the target.
  const adminProfile = getStudentProfile_(projectId, adminUid, idToken);
  if (!adminProfile || adminProfile.isAdmin !== true) throw new Error("ADMIN_REQUIRED");
  const targetProfile = getStudentProfile_(projectId, targetUid, idToken);
  if (!targetProfile) throw new Error("TARGET_NOT_FOUND");

  const lock = LockService.getScriptLock();
  if (!lock.tryLock(5000)) throw new Error("BUSY");
  try {
    const cache = CacheService.getScriptCache();
    // This cache-based limit is a best-effort operational guard, not a security boundary:
    // Apps Script CacheService may evict entries before their expiration.
    // Do not block repeated requestIds locally: OneSignal idempotency_key must receive
    // the same UUIDv4 on a retry so it can return the original result without re-sending.
    const rateKey = "rate_" + sha256_(adminUid);
    const current = Number(cache.get(rateKey) || "0");
    if (current >= 20) throw new Error("RATE_LIMITED");
    cache.put(rateKey, String(current + 1), 60);
  } finally {
    lock.releaseLock();
  }

  const payload = {
    app_id: oneSignalAppId,
    target_channel: "push",
    include_aliases: { external_id: [targetUid] },
    headings: { ja: title, en: title },
    contents: { ja: message, en: message },
    idempotency_key: requestId
  };
  const pushResponse = UrlFetchApp.fetch("https://api.onesignal.com/notifications", {
    method: "post", contentType: "application/json",
    headers: { Authorization: "Key " + oneSignalKey },
    payload: JSON.stringify(payload), muteHttpExceptions: true
  });
  const status = pushResponse.getResponseCode();
  let responseData = {};
  try { responseData = JSON.parse(pushResponse.getContentText()); } catch (_) {}
  if (status < 200 || status >= 300) throw new Error("PUSH_PROVIDER_ERROR");
  if (!responseData.id) return { ok: false, code: "NO_SUBSCRIBED_DEVICE" };
  return { ok: true, code: "SENT", notificationId: String(responseData.id) };
}

function getStudentProfile_(projectId, uid, idToken) {
  const url = "https://firestore.googleapis.com/v1/projects/" +
    encodeURIComponent(projectId) + "/databases/(default)/documents/students/" +
    encodeURIComponent(uid);
  const response = UrlFetchApp.fetch(url, {
    method: "get", headers: { Authorization: "Bearer " + idToken },
    muteHttpExceptions: true
  });
  if (response.getResponseCode() === 404) return null;
  if (response.getResponseCode() !== 200) throw new Error("PROFILE_READ_FAILED");
  const fields = (JSON.parse(response.getContentText()).fields || {});
  return { isAdmin: !!(fields.isAdmin && fields.isAdmin.booleanValue === true) };
}

function createParentResponse_(result) {
  const safe = JSON.stringify(result).replace(/</g, "\\u003c");
  const html = '<!doctype html><meta charset="utf-8"><script>' +
    'parent.postMessage({type:"push-sender-result",result:' + safe + '},"' +
    APP_ORIGIN + '");</script>';
  return HtmlService.createHtmlOutput(html)
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
}

function requiredProperty_(props, name) {
  const value = props.getProperty(name);
  if (!value) throw new Error("CONFIG_MISSING_" + name);
  return value;
}
function sha256_(value) {
  const bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, value, Utilities.Charset.UTF_8);
  return Utilities.base64EncodeWebSafe(bytes).replace(/=+$/g, "");
}
function safeErrorCode_(error) {
  const message = String(error && error.message || "");
  return /^[A-Z0-9_]{1,80}$/.test(message) ? message : "INTERNAL_ERROR";
}
