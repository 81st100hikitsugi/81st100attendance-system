/**
 * Submit one authenticated batch push request to Apps Script.
 * The Firebase ID token is sent only over HTTPS and is never logged or stored.
 */
export function submitPushViaAppsScript({scriptUrl,idToken,recipients,title,message,requestId,batchId}) {
  const missing=[];
  if(!scriptUrl) missing.push("Apps Script URL");
  if(!idToken) missing.push("Firebase認証トークン");
  if(!Array.isArray(recipients)||!recipients.length) missing.push("送信先一覧");
  if(!title) missing.push("タイトル");
  if(!message) missing.push("本文");
  if(!requestId) missing.push("requestId");
  if(!batchId) missing.push("batchId");
  if(missing.length) throw new Error("必須項目不足: "+missing.join("、"));
  let endpoint;
  try { endpoint = new URL(scriptUrl); } catch (_) { throw new Error("Apps ScriptのURLが正しくありません。"); }
  if (endpoint.protocol !== "https:" || endpoint.hostname !== "script.google.com" ||
      !/^\/macros\/s\/[^/]+\/exec$/.test(endpoint.pathname)) throw new Error("Apps Scriptの公開URLを確認してください。");
  const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
  if (!uuid.test(requestId) || !uuid.test(batchId) || recipients.length>100) throw new Error("送信情報の形式が正しくありません。");
  const clean=recipients.map(item=>{
    if(!item || !/^[A-Za-z0-9_-]{1,128}$/.test(String(item.uid||"")) ||
       !/^[A-Za-z0-9_-]{1,150}$/.test(String(item.notificationId||""))) throw new Error("送信先情報が正しくありません。");
    return {uid:String(item.uid),notificationId:String(item.notificationId)};
  });
  if(new Set(clean.map(x=>x.uid)).size!==clean.length) throw new Error("送信先が重複しています。");

  const frameName="push_frame_"+crypto.randomUUID().replace(/-/g,"");
  const iframe=document.createElement("iframe");
  iframe.name=frameName;iframe.hidden=true;iframe.setAttribute("aria-hidden","true");iframe.title="プッシュ通知送信処理";
  const form=document.createElement("form");
  form.method="POST";form.action=endpoint.href;form.target=frameName;form.enctype="application/x-www-form-urlencoded";form.hidden=true;
  const field=document.createElement("input");field.type="hidden";field.name="payload";
  field.value=JSON.stringify({idToken,recipients:clean,title:String(title).trim(),message:String(message).trim(),requestId,batchId});
  form.append(field);document.body.append(iframe,form);
  try{form.submit();}catch(error){iframe.remove();form.remove();throw error;}
  form.remove();window.setTimeout(()=>iframe.remove(),120000);
  return {submitted:true};
}
