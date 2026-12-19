/**
 * OneSignal batch push sender.
 * Firestore notifications are the source of truth; push is supplementary.
 * PUSH_SENDING_ENABLED must remain false until an explicitly approved live send.
 */
const MAX_TITLE_LENGTH = 80;
const MAX_MESSAGE_LENGTH = 500;
const MAX_REQUEST_LENGTH = 20000;
const MAX_RECIPIENTS = 100;

function doPost(e) {
  try {
    const raw = e && e.parameter && e.parameter.payload;
    if (!raw || String(raw).length > MAX_REQUEST_LENGTH) throw new Error("INVALID_REQUEST_SIZE");
    let request;
    try { request = JSON.parse(raw); } catch (_) { throw new Error("INVALID_JSON"); }
    if (!request || typeof request !== "object" || Array.isArray(request)) throw new Error("INVALID_REQUEST");
    if (request.diagnostic === "auth-only") {
      verifyAdminForDiagnostic_(request);
      verifyOneSignalApiKey_();
      console.log("ONESIGNAL_AUTH_OK_HTTP_200");
      return HtmlService.createHtmlOutput('<!doctype html><meta charset="utf-8"><title>認証確認完了</title>')
        .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
    }
    sendForVerifiedAdmin_(request);
  } catch (error) {
    console.error("Push request failed:", safeErrorCode_(error));
  }
  return HtmlService.createHtmlOutput("<!doctype html><meta charset=\"utf-8\"><title>処理完了</title>")
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
}

function verifyAdminForDiagnostic_(request) {
  const props = PropertiesService.getScriptProperties();
  const apiKey = requiredProperty_(props, "FIREBASE_API_KEY");
  const projectId = requiredProperty_(props, "FIREBASE_PROJECT_ID");
  const idToken = String(request.idToken || "");
  if (!idToken || idToken.length > 5000) throw new Error("AUTH_REQUIRED");
  const authResponse = UrlFetchApp.fetch(
    "https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=" + encodeURIComponent(apiKey),
    { method: "post", contentType: "application/json", payload: JSON.stringify({ idToken }), muteHttpExceptions: true }
  );
  if (authResponse.getResponseCode() !== 200) throw new Error("AUTH_INVALID");
  const users = (JSON.parse(authResponse.getContentText()).users || []);
  if (users.length !== 1 || !users[0].localId || users[0].disabled === true) throw new Error("AUTH_INVALID");
  const profile = getStudentProfile_(projectId, String(users[0].localId), idToken);
  if (!profile || profile.isAdmin !== true) throw new Error("ADMIN_REQUIRED");
}

function verifyOneSignalApiKey_() {
  const props = PropertiesService.getScriptProperties();
  const appId = requiredProperty_(props, "ONESIGNAL_APP_ID");
  const apiKey = requiredProperty_(props, "ONESIGNAL_REST_API_KEY");
  logOneSignalKeyMetadata_(props);
  // First check app-level authentication against the app configuration
  // endpoint. This is read-only and never creates or sends a notification.
  const appUrl = "https://api.onesignal.com/apps/" + encodeURIComponent(appId) + "?view=config";
  let appResponse;
  try {
    appResponse = UrlFetchApp.fetch(appUrl, {
      method: "get",
      headers: { Authorization: "Key " + apiKey },
      muteHttpExceptions: true
    });
  } catch (_) {
    throw new Error("ONESIGNAL_APP_AUTH_CONNECTION_FAILED");
  }
  const appCode = appResponse.getResponseCode();
  console.log("OneSignal app-auth diagnostic:", "HTTP " + appCode);
  if (appCode !== 200) {
    const appBody = sanitizeProviderDetail_(appResponse.getContentText());
    console.error("OneSignal app-auth response:", "HTTP " + appCode + (appBody ? " / " + appBody : ""));
    if (appCode === 401) throw new Error("ONESIGNAL_APP_AUTH_REJECTED_HTTP_401");
    if (appCode === 403) throw new Error("ONESIGNAL_APP_AUTH_FORBIDDEN_HTTP_403");
    throw new Error("ONESIGNAL_APP_AUTH_CHECK_HTTP_" + appCode);
  }

  // Then check the notification-list endpoint separately. Both requests are
  // read-only; neither creates nor sends a notification.
  const url = "https://api.onesignal.com/notifications?app_id=" +
    encodeURIComponent(appId) + "&limit=1";
  let response;
  try {
    response = UrlFetchApp.fetch(url, {
      method: "get",
      headers: { Authorization: "Key " + apiKey },
      muteHttpExceptions: true
    });
  } catch (_) {
    throw new Error("ONESIGNAL_AUTH_CONNECTION_FAILED");
  }
  const code = response.getResponseCode();
  if (code === 200) return;

  // Keep the provider's explanation in Cloud logs, but sanitize any echoed
  // credentials before logging. This distinguishes an invalid/revoked key,
  // a missing Authorization header, and other provider-side rejection causes.
  const safeBody = sanitizeProviderDetail_(response.getContentText());
  console.error("OneSignal auth diagnostic response:", "HTTP " + code + (safeBody ? " / " + safeBody : ""));
  if (code === 401) throw new Error("ONESIGNAL_AUTH_REJECTED_HTTP_401");
  if (code === 403) throw new Error("ONESIGNAL_AUTH_FORBIDDEN_HTTP_403");
  throw new Error("ONESIGNAL_AUTH_CHECK_HTTP_" + code);
}

function sendForVerifiedAdmin_(request) {
  const props = PropertiesService.getScriptProperties();
  const apiKey = requiredProperty_(props, "FIREBASE_API_KEY");
  const projectId = requiredProperty_(props, "FIREBASE_PROJECT_ID");
  const idToken = String(request.idToken || "");
  const title = String(request.title || "").trim();
  const message = String(request.message || "").trim();
  const requestId = String(request.requestId || "");
  const batchId = String(request.batchId || "");
  // Backward compatibility: the currently deployed main-branch page sends
  // the original single-recipient payload. Keep accepting it during cutover.
  const legacySingle = !Array.isArray(request.recipients) &&
    Boolean(request.targetUid && request.notificationId);
  const recipients = legacySingle
    ? [{ uid: String(request.targetUid), notificationId: String(request.notificationId) }]
    : request.recipients;

  if (!idToken || idToken.length > 5000) throw new Error("AUTH_REQUIRED");
  if (!title || title.length > MAX_TITLE_LENGTH) throw new Error("INVALID_TITLE");
  if (!message || message.length > MAX_MESSAGE_LENGTH) throw new Error("INVALID_MESSAGE");
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(requestId)) throw new Error("INVALID_REQUEST_ID");
  if (!legacySingle && !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(batchId)) throw new Error("INVALID_BATCH_ID");
  if (!Array.isArray(recipients) || recipients.length < 1 || recipients.length > MAX_RECIPIENTS) throw new Error("INVALID_RECIPIENTS");

  const authResponse = UrlFetchApp.fetch(
    "https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=" + encodeURIComponent(apiKey),
    { method: "post", contentType: "application/json", payload: JSON.stringify({ idToken }), muteHttpExceptions: true }
  );
  if (authResponse.getResponseCode() !== 200) throw new Error("AUTH_INVALID");
  const users = (JSON.parse(authResponse.getContentText()).users || []);
  if (users.length !== 1 || !users[0].localId || users[0].disabled === true) throw new Error("AUTH_INVALID");
  const adminUid = String(users[0].localId);
  const adminProfile = getStudentProfile_(projectId, adminUid, idToken);
  if (!adminProfile || adminProfile.isAdmin !== true) throw new Error("ADMIN_REQUIRED");

  const seen = {};
  const targetUids = [];
  recipients.forEach(item => {
    if (!item || typeof item !== "object") throw new Error("INVALID_RECIPIENT");
    const uid = String(item.uid || "");
    const notificationId = String(item.notificationId || "");
    if (!/^[A-Za-z0-9_-]{1,128}$/.test(uid) ||
        !/^[A-Za-z0-9_-]{1,150}$/.test(notificationId) || seen[uid]) {
      throw new Error("INVALID_RECIPIENT");
    }
    seen[uid] = true;
    targetUids.push(uid);
  });

  // Verify every profile and bind every requested recipient to a notification
  // written by this authenticated admin for this exact batch and message.
  recipients.forEach(item => {
    const uid = String(item.uid);
    if (!getStudentProfile_(projectId, uid, idToken)) throw new Error("TARGET_NOT_FOUND");
    const notification = getNotification_(projectId, String(item.notificationId), idToken);
    if (!notification || notification.target !== uid ||
        (!legacySingle && (notification.createdBy !== adminUid || notification.batchId !== batchId)) ||
        notification.pushRequestId !== requestId ||
        notification.title !== title || notification.message !== message) {
      throw new Error("NOTIFICATION_MISMATCH");
    }
  });

  // Independent server-side all-recipient lock. The browser flag is not a
  // security boundary: until this property is explicitly enabled, only the
  // authenticated admin may target their own single account.
  const allRecipientsEnabled =
    String(props.getProperty("PUSH_ALL_RECIPIENTS_ENABLED") || "") === "true";
  if (!allRecipientsEnabled &&
      (targetUids.length !== 1 || targetUids[0] !== adminUid)) {
    recipients.forEach(item => updateNotificationStatus_(projectId, String(item.notificationId), idToken, {
      pushStatus: "disabled", pushCode: "ALL_RECIPIENTS_DISABLED", pushProviderId: ""
    }));
    return;
  }

  // Fail closed: this code can be deployed and verified while actual delivery
  // remains impossible until the operator deliberately changes this property.
  if (String(props.getProperty("PUSH_SENDING_ENABLED") || "") !== "true") {
    recipients.forEach(item => updateNotificationStatus_(projectId, String(item.notificationId), idToken, {
      pushStatus: "disabled", pushCode: "SENDING_DISABLED", pushProviderId: ""
    }));
    return;
  }

  recipients.forEach(item => updateNotificationStatus_(projectId, String(item.notificationId), idToken, {
    pushStatus: "sending", pushCode: "SENDING", pushProviderId: ""
  }));

  let finalStatus;
  let providerDetail = "";
  try {
    const oneSignalAppId = requiredProperty_(props, "ONESIGNAL_APP_ID");
    const oneSignalKey = requiredProperty_(props, "ONESIGNAL_REST_API_KEY");
    enforceRateLimit_(adminUid);
    const payload = {
      app_id: oneSignalAppId,
      target_channel: "push",
      include_aliases: { external_id: targetUids },
      headings: { ja: title, en: title },
      contents: { ja: message, en: message },
      idempotency_key: requestId
    };
    let response;
    try {
      response = UrlFetchApp.fetch("https://api.onesignal.com/notifications", {
        method: "post", contentType: "application/json",
        headers: { Authorization: "Key " + oneSignalKey },
        payload: JSON.stringify(payload), muteHttpExceptions: true
      });
    } catch (_) { throw new Error("PROVIDER_RESULT_UNKNOWN"); }
    const code = response.getResponseCode();
    const responseText = response.getContentText();
    providerDetail = "HTTP " + code + (responseText ? " / " + sanitizeProviderDetail_(responseText) : "");
    if (code >= 500) throw new Error("PROVIDER_RESULT_UNKNOWN");
    if (code < 200 || code >= 300) throw new Error("PUSH_PROVIDER_REJECTED_HTTP_" + code);
    let data;
    try { data = JSON.parse(responseText); } catch (_) { throw new Error("PROVIDER_RESULT_UNKNOWN"); }
    if (!data || typeof data !== "object" || Array.isArray(data) || typeof data.id !== "string") {
      throw new Error("PROVIDER_RESULT_UNKNOWN");
    }
    if (data.id && !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(data.id)) {
      throw new Error("PROVIDER_RESULT_UNKNOWN");
    }
    finalStatus = data.id
      ? { pushStatus: "accepted", pushCode: "ACCEPTED_BY_ONESIGNAL", pushProviderId: data.id, pushDetail: providerDetail }
      : { pushStatus: "no_device", pushCode: "NO_SUBSCRIBED_DEVICE", pushProviderId: "", pushDetail: providerDetail };
  } catch (error) {
    const code = safeErrorCode_(error);
    const status = code === "PROVIDER_RESULT_UNKNOWN" ? "unknown" : "failed";
    recipients.forEach(item => {
      try { updateNotificationStatus_(projectId, String(item.notificationId), idToken, {
        pushStatus: status, pushCode: code, pushProviderId: "", pushDetail: providerDetail || code
      }); } catch (writeError) { console.error("Could not persist push status:", safeErrorCode_(writeError)); }
    });
    throw error;
  }

  recipients.forEach(item => updateNotificationStatus_(projectId, String(item.notificationId), idToken, finalStatus));
}

function enforceRateLimit_(adminUid) {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(5000)) throw new Error("BUSY");
  try {
    const cache = CacheService.getScriptCache();
    const key = "rate_" + sha256_(adminUid);
    const count = Number(cache.get(key) || "0");
    if (count >= 20) throw new Error("RATE_LIMITED");
    cache.put(key, String(count + 1), 60);
  } finally { lock.releaseLock(); }
}

function getStudentProfile_(projectId, uid, idToken) {
  const response = UrlFetchApp.fetch(firestoreDocumentUrl_(projectId, "students/" + uid), {
    method: "get", headers: { Authorization: "Bearer " + idToken }, muteHttpExceptions: true
  });
  if (response.getResponseCode() === 404) return null;
  if (response.getResponseCode() !== 200) throw new Error("PROFILE_READ_FAILED");
  const fields = (JSON.parse(response.getContentText()).fields || {});
  return { isAdmin: !!(fields.isAdmin && fields.isAdmin.booleanValue === true) };
}

function getNotification_(projectId, id, idToken) {
  const response = UrlFetchApp.fetch(firestoreDocumentUrl_(projectId, "notifications/" + id), {
    method: "get", headers: { Authorization: "Bearer " + idToken }, muteHttpExceptions: true
  });
  if (response.getResponseCode() === 404) return null;
  if (response.getResponseCode() !== 200) throw new Error("NOTIFICATION_READ_FAILED");
  const f = (JSON.parse(response.getContentText()).fields || {});
  const value = key => f[key] && f[key].stringValue || "";
  return { target: value("target"), createdBy: value("createdBy"), batchId: value("batchId"),
    pushRequestId: value("pushRequestId"), title: value("title"), message: value("message") };
}

function updateNotificationStatus_(projectId, id, idToken, status) {
  const url = firestoreDocumentUrl_(projectId, "notifications/" + id) +
    "?updateMask.fieldPaths=pushStatus&updateMask.fieldPaths=pushCode" +
    "&updateMask.fieldPaths=pushProviderId&updateMask.fieldPaths=pushDetail" +
    "&updateMask.fieldPaths=pushUpdatedAt&currentDocument.exists=true";
  const fields = {
    pushStatus: { stringValue: status.pushStatus },
    pushCode: { stringValue: status.pushCode },
    pushProviderId: { stringValue: status.pushProviderId || "" },
    pushDetail: { stringValue: String(status.pushDetail || "").slice(0, 500) },
    pushUpdatedAt: { timestampValue: new Date().toISOString() }
  };
  const response = UrlFetchApp.fetch(url, {
    method: "patch", contentType: "application/json",
    headers: { Authorization: "Bearer " + idToken },
    payload: JSON.stringify({ fields }), muteHttpExceptions: true
  });
  if (response.getResponseCode() !== 200) throw new Error("STATUS_WRITE_FAILED");
}

function firestoreDocumentUrl_(projectId, path) {
  return "https://firestore.googleapis.com/v1/projects/" + encodeURIComponent(projectId) +
    "/databases/(default)/documents/" + path.split("/").map(encodeURIComponent).join("/");
}
function requiredProperty_(props, name) {
  const rawValue = props.getProperty(name);
  const value = String(rawValue || "").trim();
  if (!value) throw new Error("CONFIG_MISSING_" + name);
  // Accept a copied value with or without the OneSignal header prefix.
  return name === "ONESIGNAL_REST_API_KEY" ? value.replace(/^Key\s+/i, "") : value;
}
function logOneSignalKeyMetadata_(props) {
  const raw = String(props.getProperty("ONESIGNAL_REST_API_KEY") || "");
  const trimmed = raw.trim();
  const withoutHeader = trimmed.replace(/^Key\\s+/i, "");
  // Log shape only. Never log the key, a substring, or a reversible fingerprint.
  console.log("OneSignal API key metadata:", JSON.stringify({
    rawLength: raw.length,
    trimmedLength: trimmed.length,
    startsWithAppKeyPrefix: withoutHeader.startsWith("os_v2_app_"),
    hasOuterWhitespace: raw !== trimmed,
    hasWhitespaceInsideValue: /\\s/.test(withoutHeader),
    hasAuthorizationPrefixStored: /^Key\\s+/i.test(trimmed)
  }));
}

function sha256_(value) {
  return Utilities.base64EncodeWebSafe(
    Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, value, Utilities.Charset.UTF_8)
  ).replace(/=+$/g, "");
}
function sanitizeProviderDetail_(value) {
  return String(value || "").replace(/[\r\n]+/g, " ").replace(/(Authorization|Bearer|Key)\s+[^\s,}]+/gi, "$1 [redacted]").slice(0, 350);
}
function safeErrorCode_(error) {
  const message = String(error && error.message || "");
  return /^[A-Z0-9_]{1,80}$/.test(message) ? message : "INTERNAL_ERROR";
}
