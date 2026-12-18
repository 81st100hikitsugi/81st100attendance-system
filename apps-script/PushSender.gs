/**
 * OneSignal Push Sender for Google Apps Script.
 * The browser submits a hidden-iframe POST and reads the result from Firestore.
 * requestId is one stable UUIDv4 per logical send and must be reused for retries.
 *
 * Required Script Properties:
 * FIREBASE_API_KEY, FIREBASE_PROJECT_ID, ONESIGNAL_APP_ID, ONESIGNAL_REST_API_KEY, PUSH_SENDING_ENABLED
 * Deploy only after the device-test checklist is complete.
 */
const MAX_TITLE_LENGTH = 80;
const MAX_MESSAGE_LENGTH = 500;
const MAX_REQUEST_LENGTH = 10000;

function doPost(e) {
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
    if (!request || typeof request !== "object" || Array.isArray(request)) {
      throw new Error("INVALID_REQUEST");
    }
    sendForVerifiedAdmin_(request);
  } catch (error) {
    console.error("Push request failed:", safeErrorCode_(error));
  }

  // The parent page does not trust or consume iframe messages. It observes
  // the notification document in Firestore for the authoritative result.
  return HtmlService.createHtmlOutput("<!doctype html><meta charset=\"utf-8\"><title>処理完了</title>")
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
}

function sendForVerifiedAdmin_(request) {
  const props = PropertiesService.getScriptProperties();
  const apiKey = requiredProperty_(props, "FIREBASE_API_KEY");
  const projectId = requiredProperty_(props, "FIREBASE_PROJECT_ID");

  const idToken = String(request.idToken || "");
  const targetUid = String(request.targetUid || "");
  const title = String(request.title || "").trim();
  const message = String(request.message || "").trim();
  const requestId = String(request.requestId || "");
  const notificationId = String(request.notificationId || "");

  if (!idToken || idToken.length > 5000) throw new Error("AUTH_REQUIRED");
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(targetUid)) throw new Error("INVALID_TARGET");
  if (!/^[A-Za-z0-9_-]{1,150}$/.test(notificationId)) throw new Error("INVALID_NOTIFICATION_ID");
  if (!title || title.length > MAX_TITLE_LENGTH) throw new Error("INVALID_TITLE");
  if (!message || message.length > MAX_MESSAGE_LENGTH) throw new Error("INVALID_MESSAGE");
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

  const adminProfile = getStudentProfile_(projectId, adminUid, idToken);
  if (!adminProfile || adminProfile.isAdmin !== true) throw new Error("ADMIN_REQUIRED");

  // Server-side first-run restriction: never trust the browser-only target filter.
  // This remains enforced until a separately reviewed rollout explicitly changes it.
  if (targetUid !== adminUid) throw new Error("SELF_TEST_ONLY");

  const targetProfile = getStudentProfile_(projectId, targetUid, idToken);
  if (!targetProfile) throw new Error("TARGET_NOT_FOUND");

  // Bind the request to the exact Firestore notification created by this admin.
  // This prevents using a valid admin token to update an unrelated notification.
  const notification = getNotification_(projectId, notificationId, idToken);
  if (!notification) throw new Error("NOTIFICATION_NOT_FOUND");
  if (notification.target !== targetUid || notification.pushRequestId !== requestId ||
      notification.title !== title || notification.message !== message) {
    throw new Error("NOTIFICATION_MISMATCH");
  }

  // Fail closed by default. Even after the web app is deployed, no push is sent
  // until an authorized operator explicitly sets PUSH_SENDING_ENABLED=true.
  if (String(props.getProperty("PUSH_SENDING_ENABLED") || "") !== "true") {
    updateNotificationStatus_(projectId, notificationId, idToken, {
      pushStatus: "disabled",
      pushCode: "SENDING_DISABLED",
      pushProviderId: ""
    });
    return;
  }

  // Mark as in progress before calling OneSignal. Status is read from Firestore,
  // so no postMessage/source-window assumptions are required.
  updateNotificationStatus_(projectId, notificationId, idToken, {
    pushStatus: "sending",
    pushCode: "SENDING",
    pushProviderId: ""
  });

  let finalStatus;
  try {
    const oneSignalAppId = requiredProperty_(props, "ONESIGNAL_APP_ID");
    const oneSignalKey = requiredProperty_(props, "ONESIGNAL_REST_API_KEY");
    enforceRateLimit_(adminUid);

    const payload = {
      app_id: oneSignalAppId,
      target_channel: "push",
      include_aliases: { external_id: [targetUid] },
      headings: { ja: title, en: title },
      contents: { ja: message, en: message },
      idempotency_key: requestId
    };
    let pushResponse;
    try {
      pushResponse = UrlFetchApp.fetch("https://api.onesignal.com/notifications", {
        method: "post", contentType: "application/json",
        headers: { Authorization: "Key " + oneSignalKey },
        payload: JSON.stringify(payload), muteHttpExceptions: true
      });
    } catch (_) {
      // A transport exception cannot tell us whether OneSignal received the
      // request. Preserve that ambiguity instead of marking it as a failure.
      throw new Error("PROVIDER_RESULT_UNKNOWN");
    }
    const status = pushResponse.getResponseCode();
    if (status >= 500) throw new Error("PROVIDER_RESULT_UNKNOWN");
    if (status < 200 || status >= 300) throw new Error("PUSH_PROVIDER_REJECTED");

    // A 2xx response must still contain a valid JSON object and an explicit
    // string id. An empty string is OneSignal's documented no-subscriber
    // result; a missing/malformed id is ambiguous and must not become no_device.
    let responseData;
    try {
      responseData = JSON.parse(pushResponse.getContentText());
    } catch (_) {
      throw new Error("PROVIDER_RESULT_UNKNOWN");
    }
    if (!responseData || typeof responseData !== "object" ||
        Array.isArray(responseData) || typeof responseData.id !== "string") {
      throw new Error("PROVIDER_RESULT_UNKNOWN");
    }
    const providerId = responseData.id;
    if (providerId && !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(providerId)) {
      throw new Error("PROVIDER_RESULT_UNKNOWN");
    }

    // A non-empty UUID means OneSignal accepted the request, not that a
    // device displayed it. An explicit empty string means no subscriber matched.
    finalStatus = providerId
      ? {
          pushStatus: "accepted",
          pushCode: "ACCEPTED_BY_ONESIGNAL",
          pushProviderId: providerId
        }
      : {
          pushStatus: "no_device",
          pushCode: "NO_SUBSCRIBED_DEVICE",
          pushProviderId: ""
        };
  } catch (error) {
    const code = safeErrorCode_(error);
    const outcomeUnknown = code === "PROVIDER_RESULT_UNKNOWN";
    try {
      updateNotificationStatus_(projectId, notificationId, idToken, {
        pushStatus: outcomeUnknown ? "unknown" : "failed",
        pushCode: code,
        pushProviderId: ""
      });
    } catch (statusError) {
      console.error("Could not persist push failure status:", safeErrorCode_(statusError));
    }
    throw error;
  }

  // Keep provider outcome persistence outside the provider-request catch.
  // If OneSignal accepted the push but this Firestore write fails, do NOT
  // overwrite the outcome as "failed": the delivery result is then unknown.
  try {
    updateNotificationStatus_(projectId, notificationId, idToken, finalStatus);
  } catch (statusError) {
    console.error("Could not persist provider outcome:", safeErrorCode_(statusError));
    throw new Error("STATUS_WRITE_FAILED");
  }
}

function enforceRateLimit_(adminUid) {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(5000)) throw new Error("BUSY");
  try {
    const cache = CacheService.getScriptCache();
    // Best-effort operational guard only; CacheService may evict entries early.
    // Firebase token/admin checks and Firestore Rules are the actual authority.
    const rateKey = "rate_" + sha256_(adminUid);
    const current = Number(cache.get(rateKey) || "0");
    if (current >= 20) throw new Error("RATE_LIMITED");
    cache.put(rateKey, String(current + 1), 60);
  } finally {
    lock.releaseLock();
  }
}

function getStudentProfile_(projectId, uid, idToken) {
  const url = firestoreDocumentUrl_(projectId, "students/" + uid);
  const response = UrlFetchApp.fetch(url, {
    method: "get", headers: { Authorization: "Bearer " + idToken },
    muteHttpExceptions: true
  });
  if (response.getResponseCode() === 404) return null;
  if (response.getResponseCode() !== 200) throw new Error("PROFILE_READ_FAILED");
  const fields = (JSON.parse(response.getContentText()).fields || {});
  return { isAdmin: !!(fields.isAdmin && fields.isAdmin.booleanValue === true) };
}

function getNotification_(projectId, notificationId, idToken) {
  const response = UrlFetchApp.fetch(firestoreDocumentUrl_(projectId, "notifications/" + notificationId), {
    method: "get", headers: { Authorization: "Bearer " + idToken },
    muteHttpExceptions: true
  });
  if (response.getResponseCode() === 404) return null;
  if (response.getResponseCode() !== 200) throw new Error("NOTIFICATION_READ_FAILED");
  const fields = (JSON.parse(response.getContentText()).fields || {});
  return {
    target: fields.target && fields.target.stringValue || "",
    pushRequestId: fields.pushRequestId && fields.pushRequestId.stringValue || "",
    title: fields.title && fields.title.stringValue || "",
    message: fields.message && fields.message.stringValue || ""
  };
}

function updateNotificationStatus_(projectId, notificationId, idToken, status) {
  const url = firestoreDocumentUrl_(projectId, "notifications/" + notificationId) +
    "?updateMask.fieldPaths=pushStatus&updateMask.fieldPaths=pushCode" +
    "&updateMask.fieldPaths=pushProviderId&updateMask.fieldPaths=pushUpdatedAt" +
    "&currentDocument.exists=true";
  const fields = {
    pushStatus: { stringValue: status.pushStatus },
    pushCode: { stringValue: status.pushCode },
    pushProviderId: { stringValue: status.pushProviderId || "" },
    pushUpdatedAt: { timestampValue: new Date().toISOString() }
  };
  const response = UrlFetchApp.fetch(url, {
    method: "patch",
    contentType: "application/json",
    headers: { Authorization: "Bearer " + idToken },
    payload: JSON.stringify({ fields: fields }),
    muteHttpExceptions: true
  });
  if (response.getResponseCode() !== 200) throw new Error("STATUS_WRITE_FAILED");
}

function firestoreDocumentUrl_(projectId, documentPath) {
  return "https://firestore.googleapis.com/v1/projects/" +
    encodeURIComponent(projectId) + "/databases/(default)/documents/" +
    documentPath.split("/").map(encodeURIComponent).join("/");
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
