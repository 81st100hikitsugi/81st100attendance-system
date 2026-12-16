import { initializeApp, getApps, getApp } from "https://www.gstatic.com/firebasejs/10.7.1/firebase-app.js";
import { getAuth } from "https://www.gstatic.com/firebasejs/10.7.1/firebase-auth.js";
import { getFirestore, enableMultiTabIndexedDbPersistence } from "https://www.gstatic.com/firebasejs/10.7.1/firebase-firestore.js";

// ?perf=1 で有効化する一時診断。通常利用時は計測処理を実行しない。
const PERF_HISTORY_KEY = "appPerfHistory";
export const appPerf = (() => {
  let enabled = false;
  try {
    const setting = new URLSearchParams(window.location.search).get("perf");
    if (setting === "1") sessionStorage.setItem("appPerfEnabled", "1");
    if (setting === "0") {
      sessionStorage.removeItem("appPerfEnabled");
      sessionStorage.removeItem(PERF_HISTORY_KEY);
    }
    enabled = sessionStorage.getItem("appPerfEnabled") === "1";
  } catch (_) {}
  const mark = (name) => {
    if (!enabled) return;
    try { performance.mark("app:" + name); } catch (_) {}
  };
  const measure = (name, start, end) => {
    if (!enabled) return;
    try { performance.measure("app:" + name, "app:" + start, "app:" + end); } catch (_) {}
  };
  const report = () => {
    if (!enabled) return [];
    const measures = performance.getEntriesByType("measure")
      .filter((entry) => entry.name.startsWith("app:"))
      .map((entry) => ({ name: entry.name.replace(/^app:/, ""), durationMs: Math.round(entry.duration * 10) / 10 }));
    const record = { page: location.pathname, capturedAt: new Date().toISOString(), measures };
    try {
      const history = JSON.parse(sessionStorage.getItem(PERF_HISTORY_KEY) || "[]");
      history.push(record);
      sessionStorage.setItem(PERF_HISTORY_KEY, JSON.stringify(history.slice(-20)));
    } catch (_) {}
    console.table(measures);
    return record;
  };
  const history = () => {
    try {
      const records = JSON.parse(sessionStorage.getItem(PERF_HISTORY_KEY) || "[]");
      console.table(records.flatMap((record) => record.measures.map((item) => ({ page: record.page, ...item }))));
      return records;
    } catch (_) { return []; }
  };
  if (enabled) {
    try { performance.mark("app:navigation:start", { startTime: 0 }); } catch (_) {}
    window.__appPerf = { enabled: true, mark, measure, report, history };
  }
  return { enabled, mark, measure, report, history };
})();

const firebaseModuleStarted = true;
appPerf.mark("firebase:module-start");


const firebaseConfig = {
  apiKey: "AIzaSyDtBjVT9p1JlwLZhKRLzq5secW2YyD1U0U",
  authDomain: "attendance-system-eb7d1.firebaseapp.com",
  projectId: "attendance-system-eb7d1",
  storageBucket: "attendance-system-eb7d1.firebasestorage.app",
  messagingSenderId: "803269635846",
  appId: "1:803269635846:web:6e12018f4b2db2c0747887"
};

// 既存ページとの共存を考慮し、初期化済みアプリがあれば再利用する。
appPerf.mark("firebase:init:start");
export const app = getApps().length ? getApp() : initializeApp(firebaseConfig);
export const auth = getAuth(app);
export const db = getFirestore(app);
appPerf.mark("firebase:init:end");
appPerf.measure("firebase-init", "firebase:init:start", "firebase:init:end");
appPerf.measure("navigation-to-firebase-module", "navigation:start", "firebase:module-start");
appPerf.measure("navigation-to-firebase-ready", "navigation:start", "firebase:init:end");

// Enable shared IndexedDB cache for read-only offline access where supported.
appPerf.mark("firestore:persistence:start");
// The application still disables all write controls while navigator.onLine is false.
export const persistenceReady = Promise.resolve()
  .then(() => enableMultiTabIndexedDbPersistence(db))
  .then(() => {
    appPerf.mark("firestore:persistence:end");
    appPerf.measure("firestore-persistence", "firestore:persistence:start", "firestore:persistence:end");
    return true;
  })
  .catch((error) => {
    appPerf.mark("firestore:persistence:end");
    appPerf.measure("firestore-persistence", "firestore:persistence:start", "firestore:persistence:end");
    console.warn("Firestore offline cache is unavailable:", error);
    return false;
  });
