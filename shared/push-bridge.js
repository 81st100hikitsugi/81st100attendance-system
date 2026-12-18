/**
 * Sends one push request through the Apps Script web app.
 * The Apps Script URL is configuration, never a secret.
 * The Firebase ID token is posted over HTTPS and must never be logged or stored.
 */
export function sendPushViaAppsScript({
  scriptUrl, idToken, targetUid, title, message, requestId, timeoutMs = 25000
}) {
  if (!scriptUrl || !idToken || !targetUid || !title || !message || !requestId) {
    return Promise.reject(new Error("通知送信に必要な情報が不足しています（requestIdを含む）。"));
  }

  let endpoint;
  try {
    endpoint = new URL(scriptUrl);
  } catch (_) {
    return Promise.reject(new Error("Apps ScriptのURLが正しくありません。"));
  }
  if (endpoint.protocol !== "https:" ||
      endpoint.hostname !== "script.google.com" ||
      !/^\/macros\/s\/[^/]+\/exec$/.test(endpoint.pathname)) {
    return Promise.reject(new Error("Apps Scriptの公開URLを確認してください。"));
  }

  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(requestId)) {
    return Promise.reject(new Error("requestIdにはUUID v4を指定してください。"));
  }

  return new Promise((resolve, reject) => {
    const channel = "push-" + crypto.randomUUID();
    const frameName = "push_frame_" + crypto.randomUUID().replace(/-/g, "");
    const iframe = document.createElement("iframe");
    iframe.name = frameName;
    iframe.hidden = true;
    iframe.setAttribute("aria-hidden", "true");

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
      requestId
    };
    const field = document.createElement("input");
    field.type = "hidden";
    field.name = "payload";
    field.value = JSON.stringify(payload);
    form.append(field);

    let settled = false;
    const cleanup = () => {
      window.removeEventListener("message", onMessage);
      iframe.remove();
      form.remove();
      window.clearTimeout(timer);
    };
    const finish = (callback, value) => {
      if (settled) return;
      settled = true;
      cleanup();
      callback(value);
    };
    const onMessage = (event) => {
      if (event.source !== iframe.contentWindow) return;
      if (!event.data || event.data.type !== "push-sender-result") return;
      finish(resolve, event.data.result || { ok: false, code: "EMPTY_RESPONSE" });
    };
    const timer = window.setTimeout(() => {
      finish(reject, new Error("通知送信の応答を確認できませんでした。通知一覧を確認してください。"));
    }, timeoutMs);

    window.addEventListener("message", onMessage);
    document.body.append(iframe, form);
    try {
      form.submit();
    } catch (error) {
      finish(reject, error);
    }
  });
}
