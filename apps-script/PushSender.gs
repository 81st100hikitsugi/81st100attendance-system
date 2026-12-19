/**
 * Firebase Cloud Messaging (FCM) batch push sender.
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
      verifyFcmAuth_();
      console.log("FCM_OAUTH_TOKEN_AVAILABLE");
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

// Run once from the Apps Script editor as the deployment owner to grant
// the firebase.messaging OAuth scope. This function never sends a notification.
function authorizeFcmSender() {
  requiredProperty_(PropertiesService.getScriptProperties(), "FIREBASE_PROJECT_ID");
  const accessToken = ScriptApp.getOAuthToken();
  if (!accessToken) throw new Error("FCM_OAUTH_TOKEN_UNAVAILABLE");
  console.log("FCM OAuth authorization available. No notification was sent.");
}

function verifyFcmAuth_() {
  const props = PropertiesService.getScriptProperties();
  requiredProperty_(props, "FIREBASE_PROJECT_ID");
  let accessToken;
  try {
    accessToken = ScriptApp.getOAuthToken();
  } catch (_) {
    throw new Error("FCM_OAUTH_TOKEN_UNAVAILABLE");
  }
  if (!accessToken) throw new Error("FCM_OAUTH_TOKEN_UNAVAILABLE");
  // Read-only: this checks token availability, not FCM IAM permission, and sends nothing.
  console.log("FCM OAuth token available; FCM send permission is not tested by this diagnostic.");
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
    enforceRateLimit_(adminUid);
    const accessToken = ScriptApp.getOAuthToken();
    if (!accessToken) throw new Error("FCM_OAUTH_TOKEN_UNAVAILABLE");
    const appUrl = "https://81st100hikitsugi.github.io/81st100attendance-system/employee_notifications.html";
    let attempted = 0, accepted = 0, firstMessageName = "", firstFailure = "";

    recipients.forEach(item => {
      const uid = String(item.uid);
      const tokenDocs = getFcmTokensForUser_(projectId, uid, idToken);
      tokenDocs.forEach(tokenDoc => {
        attempted++;
        const result = sendFcmMessage_(projectId, accessToken, tokenDoc.token, title, message, appUrl);
        if (result.code >= 200 && result.code < 300) {
          accepted++;
          if (!firstMessageName && result.data && typeof result.data.name === "string") firstMessageName = result.data.name;
          return;
        }
        const providerStatus = result.data && result.data.error && result.data.error.status;
        if (result.code === 404 && providerStatus === "UNREGISTERED") {
          deleteFcmToken_(projectId, uid, tokenDoc.id, idToken);
          return;
        }
        if (!firstFailure) {
          if (result.code === 401) firstFailure = "FCM_AUTH_REJECTED_HTTP_401";
          else if (result.code === 403) firstFailure = "FCM_AUTH_FORBIDDEN_HTTP_403";
          else if (result.code === 429) firstFailure = "FCM_RATE_LIMITED";
          else if (result.code >= 500) firstFailure = "PROVIDER_RESULT_UNKNOWN";
          else firstFailure = "FCM_PROVIDER_REJECTED_HTTP_" + result.code;
          providerDetail = "HTTP " + result.code + (result.safeDetail ? " / " + result.safeDetail : "");
        }
      });
    });

    if (accepted > 0) {
      finalStatus = {
        pushStatus: "accepted", pushCode: "ACCEPTED_BY_FCM",
        pushProviderId: firstMessageName,
        pushDetail: "FCM accepted " + accepted + "/" + attempted + " device(s)"
      };
    } else if (attempted === 0 || !firstFailure) {
      finalStatus = {
        pushStatus: "no_device", pushCode: "NO_FCM_REGISTERED_DEVICE",
        pushProviderId: "",
        pushDetail: attempted === 0 ? "No FCM tokens are registered for this recipient." : "All stored FCM tokens were no longer registered."
      };
    } else {
      throw new Error(firstFailure);
    }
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

function getFcmTokensForUser_(projectId, uid, idToken) {
  const url = firestoreCollectionUrl_(projectId, "students/" + uid + "/pushTokens") + "?pageSize=100";
  const response = UrlFetchApp.fetch(url, {
    method: "get", headers: { Authorization: "Bearer " + idToken }, muteHttpExceptions: true
  });
  if (response.getResponseCode() === 404) return [];
  if (response.getResponseCode() !== 200) throw new Error("FCM_TOKEN_READ_FAILED");
  const documents = (JSON.parse(response.getContentText()).documents || []);
  return documents.map(document => {
    const fields = document.fields || {};
    const token = fields.token && fields.token.stringValue || "";
    const id = String(document.name || "").split("/").pop();
    return token && id ? { id, token } : null;
  }).filter(Boolean).slice(0, 20);
}

function sendFcmMessage_(projectId, accessToken, token, title, message, appUrl) {
  const url = "https://fcm.googleapis.com/v1/projects/" + encodeURIComponent(projectId) + "/messages:send";
  const payload = {
    message: {
      token,
      // Send data-only so the dedicated service worker explicitly displays it.
      // This avoids relying on FCM's automatic notification display path on iOS PWAs.
      data: { title, body: message, url: appUrl },
      webpush: { headers: { Urgency: "high" } }
    }
  };
  let response;
  try {
    response = UrlFetchApp.fetch(url, {
      method: "post", contentType: "application/json",
      headers: { Authorization: "Bearer " + accessToken },
      payload: JSON.stringify(payload), muteHttpExceptions: true
    });
  } catch (_) { throw new Error("PROVIDER_RESULT_UNKNOWN"); }
  const code = response.getResponseCode(), raw = response.getContentText();
  let data = {};
  try { data = raw ? JSON.parse(raw) : {}; } catch (_) {}
  return { code, data, safeDetail: sanitizeProviderDetail_(raw) };
}

function deleteFcmToken_(projectId, uid, installationId, idToken) {
  const url = firestoreDocumentUrl_(projectId, "students/" + uid + "/pushTokens/" + installationId);
  const response = UrlFetchApp.fetch(url, {
    method: "delete", headers: { Authorization: "Bearer " + idToken }, muteHttpExceptions: true
  });
  if (response.getResponseCode() !== 200 && response.getResponseCode() !== 404) {
    console.warn("Could not remove an expired FCM token:", response.getResponseCode());
  }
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
function firestoreCollectionUrl_(projectId, path) {
  return "https://firestore.googleapis.com/v1/projects/" + encodeURIComponent(projectId) +
    "/databases/(default)/documents/" + path.split("/").map(encodeURIComponent).join("/");
}
function requiredProperty_(props, name) {
  const value = String(props.getProperty(name) || "").trim();
  if (!value) throw new Error("CONFIG_MISSING_" + name);
  return value;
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
