import { onAuthStateChanged, signOut } from "https://www.gstatic.com/firebasejs/10.7.1/firebase-auth.js";
import { doc, getDoc } from "https://www.gstatic.com/firebasejs/10.7.1/firebase-firestore.js";
import { auth, db, persistenceReady } from "./firebase.js";
import { mountAppShell } from "./app-shell.js";

export async function getUserProfile(user) {
  if (!user) return null;
  await persistenceReady;
  const snapshot = await getDoc(doc(db, "students", user.uid));
  if (!snapshot.exists()) return null;
  return { uid: user.uid, ...snapshot.data() };
}


 // 認証・プロフィール取得を待たずに共通ヘッダーとナビゲーションを配置する。
 // 後からシェルが挿入されて本文全体が押し下げられるレイアウトシフトを防ぐ。
function mountShellBeforeAuthentication() {
  if (!document.body?.classList.contains("app-shell-pending")) return;
  const path = window.location.pathname;
  const nested = /\/(wood|learning)\//.test(path);
  const base = nested ? "../" : "./";
  const active = path.includes("/wood/") ? "wood"
    : path.includes("/learning/") ? "learning"
    : /\/(employee_|admin_)/.test(path) ? "attendance"
    : "home";
  mountAppShell({ active, links: [
    { id: "home", label: "ホーム", href: base + "home.html" },
    { id: "attendance", label: "出勤", href: base + "employee_home.html" },
    { id: "learning", label: "学習", href: base + "learning/index.html" },
    { id: "wood", label: "木材", href: base + "wood/index.html" }
  ] });
}

/**
 * 新しい統合画面用の認証ガード。
 * roleは業務上の役職、isAdminはシステム管理者権限として独立させる。
 * isAdminがtrueのときだけ管理者と判定し、role名から推測しない。
 */
export function requireUser({ loginUrl = "../index.html", onReady, onError } = {}) {
  mountShellBeforeAuthentication();
  return onAuthStateChanged(auth, async (user) => {
    if (!user) {
      window.location.replace(loginUrl);
      return;
    }

    try {
      const profile = await getUserProfile(user);
      if (!profile) {
        if (onError) {
          onError(new Error("ユーザー情報が登録されていません。"));
          document.body.classList.add("app-shell-ready");
        } else window.location.replace(loginUrl);
        return;
      }
      if (onReady) await onReady({ user, profile });
    } catch (error) {
      console.error("ユーザー情報の取得に失敗しました:", error);
      if (onError) onError(error);
      document.body.classList.add("app-shell-ready");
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
  await signOut(auth);
  window.location.replace(redirectUrl);
}
