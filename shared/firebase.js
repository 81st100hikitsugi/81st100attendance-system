import { initializeApp, getApps, getApp } from "https://www.gstatic.com/firebasejs/10.7.1/firebase-app.js";
import { getAuth } from "https://www.gstatic.com/firebasejs/10.7.1/firebase-auth.js";
import { getFirestore, enableMultiTabIndexedDbPersistence } from "https://www.gstatic.com/firebasejs/10.7.1/firebase-firestore.js";

export const firebaseConfig = {
  apiKey: "AIzaSyDtBjVT9p1JlwLZhKRLzq5secW2YyD1U0U",
  authDomain: "attendance-system-eb7d1.firebaseapp.com",
  projectId: "attendance-system-eb7d1",
  storageBucket: "attendance-system-eb7d1.firebasestorage.app",
  messagingSenderId: "803269635846",
  appId: "1:803269635846:web:6e12018f4b2db2c0747887"
};

// 既存ページとの共存を考慮し、初期化済みアプリがあれば再利用する。
export const app = getApps().length ? getApp() : initializeApp(firebaseConfig);
export const auth = getAuth(app);
export const db = getFirestore(app);

// iPad PWAの原因切り分け用。診断ページで明示的に有効化した場合だけ
// IndexedDB永続化を初期化せず、通常のFirestore通信で動作するかを確認する。
let skipPersistenceForTest = false;
try {
  skipPersistenceForTest = localStorage.getItem("ipadPwaSkipFirestorePersistenceTest") === "1";
} catch (error) {
  console.warn("Firestore診断モードの設定を確認できません:", error);
}

// 通常利用では従来どおりIndexedDB永続化を有効化する。
// 診断モードは端末内のキャッシュを使わない検証であり、Firestore上のデータは変更しない。
export const persistenceReady = skipPersistenceForTest
  ? Promise.resolve(false)
  : Promise.resolve()
      .then(() => enableMultiTabIndexedDbPersistence(db))
      .then(() => true)
      .catch((error) => {
        console.warn("Firestore offline cache is unavailable:", error);
        return false;
      });

if (skipPersistenceForTest) {
  console.warn("[iPad PWA診断] Firestore IndexedDB永続化を一時的にスキップしています。");
}
