import { db } from "../../shared/firebase.js";
import { requireUser } from "../../shared/auth.js";
import { mountAppShell } from "../../shared/app-shell.js?v=20261120-9";
import { collection, getDocs, getDocsFromCache } from "https://www.gstatic.com/firebasejs/10.7.1/firebase-firestore.js";
import { persistenceReady } from "../../shared/firebase.js";
const subjects=["数学Ⅰ・Ⅱ","現代の国語","論理・表現Ⅰ","情報Ⅰ","保健","言語文化","数学A","公共","英語コミュニケーションⅠ","生物基礎","地理総合","歴史総合","その他"],$=id=>document.getElementById(id);
const links=[{id:"home",label:"ホーム",href:"../home.html"},{id:"attendance",label:"出勤",href:"../employee_home.html"},{id:"learning",label:"学習",href:"./index.html"},{id:"wood",label:"木材",href:"../wood/index.html"}];let infos=[],dictionary=[];
function norm(v){return String(v??"").normalize("NFKC").toLowerCase().replace(/[ぁ-ゖ]/g,c=>String.fromCharCode(c.charCodeAt(0)+96)).trim()}
function matches(name,q){if(!q)return true;const n=norm(name);return n.includes(q)||dictionary.some(d=>{const b=norm(d.baseWord);return b&&n.includes(b)&&(d.alternativeWords||[]).some(a=>norm(a).includes(q))})}
function dateOnly(d){return new Date(d.getFullYear(),d.getMonth(),d.getDate())}
function endDate(p){const t=dateOnly(new Date());if(p==="today")return t;if(p==="tomorrow"){t.setDate(t.getDate()+1);return t}if(p==="week"){t.setDate(t.getDate()+(7-(t.getDay()||7)));return t}if(p==="month")return new Date(t.getFullYear(),t.getMonth()+1,0);return null}
function millis(v){return v?.toMillis?.()??(v?new Date(v).getTime()||0:0)}
function format(s){if(!s)return"";const [y,m,d]=s.split("-");return `${y}年${Number(m)}月${Number(d)}日`}
function render(){const q=norm($("searchInput").value),sub=$("filterSubmission").checked,test=$("filterTest").checked,expired=$("showExpired").checked,today=dateOnly(new Date()),limit=new Date(today),end=endDate($("periodSelect").value);limit.setDate(limit.getDate()-7);const rows=infos.filter(x=>{if(x.category==="提出物"&&!sub||x.category==="小テスト"&&!test||x.category==="NONE"||!matches(x.name,q))return false;if(!x.dueDate)return true;const due=dateOnly(new Date(x.dueDate+"T00:00:00"));if(due<today)return expired&&due>=limit;return !end||due<=end}).sort((a,b)=>!a.dueDate&&!b.dueDate?millis(b.createdAt)-millis(a.createdAt):!a.dueDate?1:!b.dueDate?-1:a.dueDate.localeCompare(b.dueDate)||millis(b.createdAt)-millis(a.createdAt));const list=$("learningInfoList");list.replaceChildren();if(!rows.length){const p=document.createElement("p");p.className="empty-message";p.textContent="該当する情報はありません。";list.append(p);return}for(const x of rows){const card=document.createElement("article");card.className="learning-card";const h=document.createElement("h3");h.textContent=x.name||"（名称未設定）";card.append(h);const c=document.createElement("span");c.className="category";c.textContent=x.category||"NONE";card.append(c);if(x.dueDate){const p=document.createElement("p");p.className="due-date";if(dateOnly(new Date(x.dueDate+"T00:00:00"))<today)p.classList.add("expired");p.textContent="期限："+format(x.dueDate);card.append(p)}if(x.notes){const p=document.createElement("p");p.className="note-text collapsed";p.textContent=x.notes;card.append(p);requestAnimationFrame(()=>{if(p.scrollHeight>p.clientHeight+1){const b=document.createElement("button");b.className="note-toggle";b.textContent="続きを読む";b.onclick=()=>{const c=p.classList.toggle("collapsed");b.textContent=c?"続きを読む":"閉じる"};card.append(b)}})}const s=document.createElement("div");s.className="subject-name";s.textContent=x.subject||"";card.append(s);list.append(card)}}
function initSubjects(){const list=$("subjectList");subjects.forEach(subject=>{const a=document.createElement("a");a.className="subject-link";a.textContent=subject;a.href="./subjects/subject.html?subject="+encodeURIComponent(subject);const arrow=document.createElement("span");arrow.textContent="›";a.append(arrow);list.append(a)});$("subjectToggle").onclick=()=>{const open=$("subjectToggle").getAttribute("aria-expanded")==="true";$("subjectToggle").setAttribute("aria-expanded",String(!open));list.hidden=open;$("subjectToggleText").textContent=open?"すべての教科を表示":"教科一覧を閉じる";$("subjectToggleIcon").textContent=open?"▼":"▲"}}
async function readDocs(ref){try{return await getDocs(ref)}catch(e){if(!navigator.onLine)return await getDocsFromCache(ref);throw e}}
async function load(){try{
 await persistenceReady;
 const infoRef=collection(db,"learningInfos"),dictionaryRef=collection(db,"searchDictionary");
 const cached=await Promise.all([getDocsFromCache(infoRef).catch(()=>null),getDocsFromCache(dictionaryRef).catch(()=>null)]);
 if(cached[0]||cached[1]){
  if(cached[0])infos=cached[0].docs.map(d=>({id:d.id,...d.data()})).filter(x=>!x.deletedAt);
  if(cached[1])dictionary=cached[1].docs.map(d=>d.data());
  render();$("learningStatus").textContent="保存済みデータを表示しています。最新情報を確認中...";
 }
 const [a,b]=await Promise.all([readDocs(infoRef),readDocs(dictionaryRef)]);
 infos=a.docs.map(d=>({id:d.id,...d.data()})).filter(x=>!x.deletedAt);dictionary=b.docs.map(d=>d.data());render();
 if(!infos.length)$("learningStatus").textContent="学習情報がまだ登録されていません。";else $("learningStatus").textContent="";
}catch(e){console.error(e);if(!infos.length){$("learningInfoList").textContent="学習情報を読み込めませんでした。アクセス権限を確認してください。";$("learningStatus").textContent="読み込みに失敗しました。管理者に確認してください。"}else $("learningStatus").textContent="保存済みデータを表示しています。最新情報を取得できませんでした。"}}
["searchInput","filterSubmission","filterTest","showExpired","periodSelect"].forEach(id=>{ $(id).addEventListener("input",render);$(id).addEventListener("change",render)});
initSubjects();requireUser({
 loginUrl:"../index.html",
 onUser:()=>{void load()},
 onReady:({profile})=>{$("learningAdminTools").hidden=profile?.isAdmin!==true;mountAppShell({active:"learning",profile,links,homeHref:"../home.html",logoutUrl:"../index.html"})},
 onError:()=>{$("learningStatus").textContent="ユーザー情報を確認できませんでした。"}
});
