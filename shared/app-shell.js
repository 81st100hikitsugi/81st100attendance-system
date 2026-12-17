const PAGE_BACK_LINKS = [
  { path: "employee_attendance.html", href: "./employee_home.html", label: "出勤管理へ戻る" },
  { path: "employee_history.html", href: "./employee_home.html", label: "出勤管理へ戻る" },
  { path: "employee_notifications.html", href: "./employee_home.html", label: "出勤管理へ戻る" },
  { path: "employee_shift.html", href: "./employee_home.html", label: "出勤管理へ戻る" },
  { path: "admin_shift_create.html", href: "./admin_home.html", label: "管理者メニューへ戻る" },
  { path: "admin_shift_attendance_all.html", href: "./admin_home.html", label: "管理者メニューへ戻る" },
  { path: "admin_late_early.html", href: "./admin_home.html", label: "管理者メニューへ戻る" },
  { path: "admin_notifications_create.html", href: "./admin_home.html", label: "管理者メニューへ戻る" },
  { path: "admin_students.html", href: "./admin_home.html", label: "管理者メニューへ戻る" },
  { path: "admin_work_plans.html", href: "./admin_home.html", label: "管理者メニューへ戻る" },

  { path: "wood/detail.html", href: "./index.html", label: "木材一覧へ戻る" },
  { path: "wood/bulk-update.html", href: "./index.html", label: "木材一覧へ戻る" },
  { path: "learning/subjects/subject.html", href: "../index.html", label: "学習情報一覧へ戻る" },
  { path: "learning/admin/dictionary.html", href: "../index.html", label: "学習情報一覧へ戻る" }
];

const DEFAULT_LINKS = [
  { id: "home", label: "ホーム", icon: "home", href: "../home.html" },
  { id: "attendance", label: "出勤", icon: "attendance", href: "../employee_home.html" },
  { id: "learning", label: "学習", icon: "learning", href: "../learning/index.html" },
  { id: "wood", label: "木材", icon: "wood", href: "../wood/index.html" }
];

const NAV_ICON_FILES = {
  home: "home.svg",
  attendance: "attendance.svg",
  learning: "learning.svg",
  wood: "wood.svg"
};
const NAV_ICON_BASE = new URL("../assets/icons/", import.meta.url);

const warmedNavigationTargets = new Set();
const warmedModuleTargets = new Set();

function warmModule(url) {
  if (warmedModuleTargets.has(url) || !/^https:\/\//.test(url)) return;
  warmedModuleTargets.add(url);
  const preload = document.createElement("link");
  preload.rel = "modulepreload";
  preload.href = url;
  preload.crossOrigin = "anonymous";
  document.head.append(preload);
}

function warmNavigationTarget(href) {
  if (!navigator.onLine) return;
  const target = new URL(href, location.href);
  if (target.origin !== location.origin || warmedNavigationTargets.has(target.href)) return;
  warmedNavigationTargets.add(target.href);

  // ナビゲーション先のHTMLを先に取得し、ページ固有のCSSとJSモジュールも温めておく。
  // Service Workerのキャッシュがあれば即時に返るため、通常の画面遷移は待たせない。
  fetch(target.href, { credentials: "same-origin", cache: "force-cache" })
    .then(response => response.ok ? response.text() : "")
    .then(html => {
      if (!html) return;
      const parsed = new DOMParser().parseFromString(html, "text/html");
      parsed.querySelectorAll('script[type="module"][src]').forEach(script => {
        warmModule(new URL(script.getAttribute("src"), target).href);
      });
      parsed.querySelectorAll('script[type="module"]:not([src])').forEach(script => {
        const imports = script.textContent.matchAll(/\bfrom\s*["']([^"']+)["']|\bimport\s*["']([^"']+)["']/g);
        for (const match of imports) {
          const specifier = match[1] || match[2];
          try { warmModule(new URL(specifier, target).href); } catch {}
        }
      });
      parsed.querySelectorAll('link[rel="stylesheet"][href]').forEach(style => {
        const url = new URL(style.getAttribute("href"), target).href;
        if (url.startsWith(location.origin)) {
          const preload = document.createElement("link");
          preload.rel = "prefetch";
          preload.as = "style";
          preload.href = url;
          document.head.append(preload);
        }
      });
    })
    .catch(() => {});
}

function prepareNavigationLink(link) {
  if (link.dataset.appPrefetchBound === "true") return;
  link.dataset.appPrefetchBound = "true";
  const warm = () => warmNavigationTarget(link.href);
  link.addEventListener("pointerenter", warm, { passive: true });
  link.addEventListener("focus", warm, { passive: true });
  link.addEventListener("touchstart", warm, { passive: true, once: true });
}

function mountDiagnosticShortcut() {
  const enabled = (() => {
    try { return localStorage.getItem("ipadPwaSkipFirestorePersistenceTest") === "1"; }
    catch { return false; }
  })();
  const existing = document.getElementById("ipad-pwa-diagnostic-shortcut");
  if (!enabled) { existing?.remove(); return; }
  if (existing) return;
  const link = document.createElement("a");
  link.id = "ipad-pwa-diagnostic-shortcut";
  link.href = new URL("../ipad-pwa-diagnostic.html", import.meta.url).href;
  link.textContent = "iPad診断";
  link.style.cssText = "position:fixed;right:12px;bottom:88px;z-index:10000;padding:10px 14px;border-radius:999px;background:#263445;color:#fff;text-decoration:none;font:600 14px system-ui;box-shadow:0 2px 8px #0003";
  document.body.append(link);
}

export function mountAppShell({
  active = "",
  profile = {},
  links = DEFAULT_LINKS,
  root = document.body,
  homeHref = "../home.html",
  logoutUrl = "../index.html"
} = {}) {
  mountDiagnosticShortcut();
  const existingShell = root.querySelector(".app-shell");
  if (existingShell) {
    const nav = existingShell.querySelector(".app-bottom-nav");
    if (nav) {
      links.forEach((item, index) => {
        let link = nav.querySelectorAll(".app-nav-link")[index];
        if (!link) {
          link = document.createElement("a");
          link.className = "app-nav-link";
          nav.append(link);
        }
        link.href = item.href;
        link.classList.toggle("is-active", item.id === active);
        if (item.id === active) link.setAttribute("aria-current", "page");
        else link.removeAttribute("aria-current");

        let icon = link.querySelector(".app-nav-icon");
        if (!icon) {
          icon = document.createElement("img");
          icon.className = "app-nav-icon";
          icon.alt = "";
          icon.setAttribute("aria-hidden", "true");
          link.prepend(icon);
        }
        const iconKey = item.icon || item.id;
        const iconFile = NAV_ICON_FILES[iconKey];
        if (iconFile) {
          const iconUrl = new URL(iconFile, NAV_ICON_BASE);
          if (iconKey === "wood") iconUrl.searchParams.set("v", "20261122-10");
          icon.src = iconUrl.href;
        }
        let label = link.querySelector(".app-nav-label");
        if (!label) {
          label = document.createElement("span");
          label.className = "app-nav-label";
          link.append(label);
        }
        label.textContent = item.label;
        prepareNavigationLink(link);
      });
      nav.querySelectorAll(".app-nav-link").forEach((link, index) => {
        if (index >= links.length) link.remove();
      });
    }
    document.body.classList.remove("app-shell-pending");
    document.body.classList.add("app-shell-ready");
    return existingShell;
  }
  const shell = document.createElement("div");
  shell.className = "app-shell";

  const header = document.createElement("header");
  const currentPath = window.location.pathname;
  const backConfig = PAGE_BACK_LINKS.find((item) => currentPath.endsWith(item.path));

  if (backConfig) {
    // 下層ページ：戻るボタンとページ名を一体化したヘッダー
    header.className = "app-page-header";

    const backLink = document.createElement("a");
    backLink.className = "app-page-back-link";
    backLink.href = backConfig.href;
    backLink.textContent = "＜";
    backLink.title = backConfig.label;
    backLink.setAttribute("aria-label", backConfig.label);

    const pageTitle = document.createElement("h1");
    pageTitle.className = "app-page-header-title";
    pageTitle.textContent = (document.title || "ページ").split(" - ")[0].trim();

    header.append(backLink, pageTitle);
  } else {
    // 各システムのホーム：ユーザー情報欄を廃止し、システム名だけを表示
    header.className = "app-home-header";
    const title = document.createElement("h1");
    title.className = "app-home-header-title";

    if (currentPath.endsWith("/learning/index.html")) {
      title.textContent = "学習情報管理";
    } else if (currentPath.endsWith("/wood/index.html")) {
      title.textContent = "木材管理";
    } else if (currentPath.endsWith("/employee_home.html") || currentPath.endsWith("/admin_home.html")) {
      title.textContent = "出勤管理";
    } else {
      title.textContent = "業務管理";
    }
    header.append(title);
  }
  shell.append(header);

  const nav = document.createElement("nav");
  nav.className = "app-bottom-nav";
  nav.setAttribute("aria-label", "メインメニュー");

  for (const item of links) {
    const link = document.createElement("a");
    link.href = item.href;
    const icon = document.createElement("img");
    icon.className = "app-nav-icon";
    icon.alt = "";
    icon.setAttribute("aria-hidden", "true");
    const iconKey = item.icon || item.id;
    const iconFile = NAV_ICON_FILES[iconKey];
    if (iconFile) { const iconUrl = new URL(iconFile, NAV_ICON_BASE); if (iconKey === "wood") iconUrl.searchParams.set("v", "20261122-10"); icon.src = iconUrl.href; }
    const label = document.createElement("span");
    label.className = "app-nav-label";
    label.textContent = item.label;
    link.append(icon, label);
    link.className = item.id === active ? "app-nav-link is-active" : "app-nav-link";
    if (item.id === active) link.setAttribute("aria-current", "page");
    nav.append(link);
    prepareNavigationLink(link);
  }

  shell.append(nav);
  root.prepend(shell);
  document.body.classList.remove("app-shell-pending");
  document.body.classList.add("app-shell-ready");
  return shell;
}
