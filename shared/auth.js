import { onAuthStateChanged, signOut } from "https://www.gstatic.com/firebasejs/10.7.1/firebase-auth.js";
import { doc, getDoc } from "https://www.gstatic.com/firebasejs/10.7.1/firebase-firestore.js";
import { auth, db, persistenceReady } from "./firebase.js";
import { mountAppShell } from "./app-shell.js?v=20261219-12";

export async function getUserProfile(user) {
  if (!user) return null;
  await persistenceReady;
  const snapshot = await getDoc(doc(db, "students", user.uid));
  if (!snapshot.exists()) return null;
  return { uid: user.uid, ...snapshot.data() };
}


 // 認証・プロフィール取得を待たずに共通ヘッダーとナビゲーションを配置する。
 // 後からシェルが挿入されて本文全体が押し下げられるレイアウトシフトを防ぐ。
function showAuthLoadingScreen() {
  if (document.getElementById("auth-loading-screen")) return;
  const screen = document.createElement("div");
  screen.id = "auth-loading-screen";
  screen.className = "auth-loading-screen";
  screen.setAttribute("role", "status");
  screen.setAttribute("aria-live", "polite");
  const content = document.createElement("div");
  content.className = "auth-loading-content";
  const mark = document.createElement("div");
  mark.className = "auth-loading-mark";
  mark.setAttribute("aria-hidden", "true");
  mark.textContent = "業";
  const caption = document.createElement("p");
  caption.className = "auth-loading-caption";
  caption.textContent = "ログイン状態を確認しています...";
  content.append(mark, caption);
  screen.append(content);
  document.body.append(screen);
}
function hideAuthLoadingScreen() {
  const screen = document.getElementById("auth-loading-screen");
  if (!screen) return;
  screen.classList.add("is-leaving");
  window.setTimeout(() => screen.remove(), 200);
}
function mountShellBeforeAuthentication() {
  showAuthLoadingScreen();
  if (!document.body?.classList.contains("app-shell-pending")) return;
  // shared/auth.js は常にアプリの shared/ 配下にあるため、ここからアプリルートを解決する。
  // 教科ページのように階層が深いURLでも、ナビゲーション先がずれない。
  const appRoot = new URL("../", import.meta.url);
  const path = window.location.pathname;
  const active = path.includes("/wood/") ? "wood"
    : path.includes("/learning/") ? "learning"
    : /\/(employee_|admin_)/.test(path) ? "attendance"
    : "home";
  const links = [
    { id: "home", label: "ホーム", icon: "home", href: new URL("home.html", appRoot).href },
    { id: "attendance", label: "出勤", icon: "attendance", href: new URL("employee_home.html", appRoot).href },
    { id: "learning", label: "学習", icon: "learning", href: new URL("learning/index.html", appRoot).href },
    { id: "wood", label: "木材", icon: "wood", href: new URL("wood/index.html", appRoot).href }
  ];
  mountAppShell({ active, links, homeHref: new URL("home.html", appRoot).href, logoutUrl: new URL("index.html", appRoot).href });
}

/**
 * 新しい統合画面用の認証ガード。
 * roleは業務上の役職、isAdminはシステム管理者権限として独立させる。
 * isAdminがtrueのときだけ管理者と判定し、role名から推測しない。
 */
export function requireUser({ loginUrl = "../index.html", onUser, onReady, onError } = {}) {
  mountShellBeforeAuthentication();
  return onAuthStateChanged(auth, async (user) => {
    if (!user) {
      window.location.replace(loginUrl);
      return;
    }

    // 認証状態が復元された時点で、プロフィール取得を待たずに画面データの読み込みを開始できる。
    // このコールバックは表示データ用に限定し、権限判定や編集UIの有効化には使わない。
    if (onUser) {
      try {
        const pending = onUser({ user });
        if (pending && typeof pending.catch === "function") {
          pending.catch((error) => console.error("認証後の先行読み込みに失敗しました:", error));
        }
      } catch (error) {
        console.error("認証後の先行読み込みに失敗しました:", error);
      }
    }

    try {
      const profile = await getUserProfile(user);
      if (!profile) {
        if (onError) {
          onError(new Error("ユーザー情報が登録されていません。"));
          document.body.classList.add("app-shell-ready");
          hideAuthLoadingScreen();
        } else window.location.replace(loginUrl);
        return;
      }
      if (onReady) await onReady({ user, profile });
      hideAuthLoadingScreen();
    } catch (error) {
      console.error("ユーザー情報の取得に失敗しました:", error);
      if (onError) onError(error);
      document.body.classList.add("app-shell-ready");
      hideAuthLoadingScreen();
    }
  });
}

export function requireAdmin({ loginUrl = "../index.html", deniedUrl = "../employee_home.html", onReady, onError } = {}) {
  return requireUser({
    loginUrl,
    onReady: async (context) => {
      if (context.profile.isAdmin !== true) {
        window.location.replace(deniedUrl);
        return;
      }
      if (onReady) await onReady(context);
    },
    onError
  });
}

export async function logout(redirectUrl = "../index.html") {
  if (auth.currentUser) {
    try {
      const { removeFcmTokenForUser } = await import("./fcm-push.js");
      await removeFcmTokenForUser(auth.currentUser.uid);
    } catch (error) {
      console.warn("FCM端末登録の解除を確認できませんでした。", error);
    }
  }
  await signOut(auth);
  window.location.replace(redirectUrl);
}
