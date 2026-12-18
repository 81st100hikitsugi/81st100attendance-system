/**
 * Submit a push request to Apps Script through a hidden iframe.
 * The iframe response is intentionally not read: Apps Script records the
 * authoritative outcome on the notification document in Firestore.
 * Firebase ID tokens are POSTed over HTTPS and must never be logged or stored.
 */
export function submitPushViaAppsScript({
  scriptUrl, idToken, targetUid, title, message, requestId, notificationId
}) {
  if (!scriptUrl || !idToken || !targetUid || !title || !message || !requestId || !notificationId) {
    throw new Error("通知送信に必要な情報が不足しています。");
  }

  let endpoint;
  try {
    endpoint = new URL(scriptUrl);
  } catch (_) {
    throw new Error("Apps ScriptのURLが正しくありません。");
  }
  if (endpoint.protocol !== "https:" ||
      endpoint.hostname !== "script.google.com" ||
      !/^\/macros\/s\/[^/]+\/exec$/.test(endpoint.pathname)) {
    throw new Error("Apps Scriptの公開URLを確認してください。");
  }
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(requestId)) {
    throw new Error("requestIdにはUUID v4を指定してください。");
  }
  if (!/^[A-Za-z0-9_-]{1,150}$/.test(notificationId)) {
    throw new Error("通知IDの形式が正しくありません。");
  }

  const frameName = "push_frame_" + crypto.randomUUID().replace(/-/g, "");
  const iframe = document.createElement("iframe");
  iframe.name = frameName;
  iframe.hidden = true;
  iframe.setAttribute("aria-hidden", "true");
  iframe.title = "プッシュ通知送信処理";

  const form = document.createElement("form");
  form.method = "POST";
  form.action = endpoint.href;
  form.target = frameName;
  form.enctype = "application/x-www-form-urlencoded";
  form.hidden = true;

  const payload = {
    idToken,
    targetUid,
    title: String(title).trim(),
    message: String(message).trim(),
    requestId,
    notificationId
  };
  const field = document.createElement("input");
  field.type = "hidden";
  field.name = "payload";
  field.value = JSON.stringify(payload);
  form.append(field);

  document.body.append(iframe, form);
  try {
    form.submit();
  } catch (error) {
    iframe.remove();
    form.remove();
    throw error;
  }
  form.remove();

  // Keep the target frame alive while Apps Script processes the POST.
  // Firestore status observation, not iframe messaging, completes the UI flow.
  window.setTimeout(() => iframe.remove(), 120000);
  return { submitted: true };
}
