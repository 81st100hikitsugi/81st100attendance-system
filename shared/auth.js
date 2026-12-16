import { onAuthStateChanged, signOut } from "https://www.gstatic.com/firebasejs/10.7.1/firebase-auth.js";
import { doc, getDoc, getDocFromCache } from "https://www.gstatic.com/firebasejs/10.7.1/firebase-firestore.js";
import { auth, db, appPerf } from "./firebase.js";

export async function getUserProfile(user) {
  if (!user) return null;
  // 起動時にFirestoreの永続化初期化やネットワーク応答を待たず、
  // まず端末内キャッシュからプロフィールを取得する。
  const profileRef = doc(db, "students", user.uid);
  appPerf.mark("profile:cache-read:start");
  try {
    const cached = await getDocFromCache(profileRef);
    appPerf.mark("profile:cache-read:end");
    appPerf.measure("profile-cache-read", "profile:cache-read:start", "profile:cache-read:end");
    if (cached.exists()) return { uid: user.uid, ...cached.data() };
  } catch (cacheError) {
    appPerf.mark("profile:cache-read:end");
    appPerf.measure("profile-cache-read", "profile:cache-read:start", "profile:cache-read:end");
  }

  // 初回ログインなどキャッシュがない場合のみサーバーから取得する。
  appPerf.mark("profile:server-read:start");
  const snapshot = await Promise.race([
    getDoc(profileRef),
    new Promise((_, reject) => {
      setTimeout(() => reject(new Error("プロフィール取得がタイムアウトしました。")), 3500);
    })
  ]);
  appPerf.mark("profile:server-read:end");
  appPerf.measure("profile-server-read", "profile:server-read:start", "profile:server-read:end");
  if (!snapshot.exists()) return null;
  return { uid: user.uid, ...snapshot.data() };
}

/**
 * 新しい統合画面用の認証ガード。
 * roleは業務上の役職、isAdminはシステム管理者権限として独立させる。
 * isAdminがtrueのときだけ管理者と判定し、role名から推測しない。
 */
export function requireUser({ loginUrl = "../index.html", onReady, onError } = {}) {
  return onAuthStateChanged(auth, async (user) => {
    appPerf.mark("auth:callback");
    appPerf.measure("navigation-to-auth-callback", "navigation:start", "auth:callback");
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
      appPerf.mark("page:init:start");
      if (onReady) await onReady({ user, profile });
      appPerf.mark("page:init:end");
      appPerf.measure("page-initialization", "page:init:start", "page:init:end");
      appPerf.measure("navigation-to-page-ready", "navigation:start", "page:init:end");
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
