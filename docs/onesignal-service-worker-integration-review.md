# OneSignal Service Worker 統合の静的レビュー（2026-12-18）

## 確認した現状

- `index.html` はページ読み込み後に `navigator.serviceWorker.register("./service-worker.js")` を実行する。
- `manifest.json` の `scope` と `start_url` は `./`。GitHub Pages のプロジェクトサイトでは、アプリの配置先である `/81st100attendance-system/` が基準になる。
- 既存の `service-worker.js` は classic Service Worker。install / activate / fetch の各イベントを処理し、キャッシュ名は `attendance-system-v92`。
- 既存workerはPWAのページキャッシュとオフライン表示を担っているため、削除・置換・同一scopeへの別worker追加をしない。
- OneSignal SDKの初期化・ページSDK読み込み・端末登録はまだ実装されていない。

## OneSignal v16の仕様確認

- ページ側SDK: `https://cdn.onesignal.com/sdks/web/v16/OneSignalSDK.page.js`
- Service Worker側SDK: `importScripts("https://cdn.onesignal.com/sdks/web/v16/OneSignalSDK.sw.js")`
- SDK v16では `OneSignalDeferred` と `OneSignal.init()` を使う。
- カスタムworkerを使う場合、`OneSignal.init()` の `serviceWorkerPath` と `serviceWorkerParam.scope` で場所を指定できる。
- 参考: https://github.com/OneSignal/OneSignal-Website-SDK/blob/main/MIGRATION_GUIDE.md
- 参考: https://github.com/OneSignal/react-onesignal

## 現時点の設計判断

有力な候補は、既存の `service-worker.js` を維持し、そのworkerにOneSignalのworker SDKを読み込ませ、ページ側のOneSignal初期化でも同じworker URLとアプリのscopeを指定する方法。

ただし、公式SDKの設定項目が存在することは、既存のキャッシュ処理・install / activate / fetchとの共存を保証しない。実機での検証前に既存workerへ `importScripts` を追加しない。

## 次の検証順序

1. 本番とは分離した検証ブランチで、既存workerのコピーを使う統合テスト案を作る。
2. ページ側で `serviceWorkerPath` と `serviceWorkerParam.scope` がGitHub Pagesの実際のアプリサブパスを指すことを確認する。
3. SDK初期化だけを確認し、通知許可は自動要求しない。
4. 利用者本人が明示的に操作した場合だけ購読を要求する。
5. 既存キャッシュ、画面遷移、オフライン動作が維持されることを確認する。
6. Windows Chrome / Edge、Android Chrome、iPad Safari、iPad Edge PWAを個別に確認する。

## 未実施・禁止事項

- このレビューではソースコードを変更していない。
- OneSignal SDK初期化、端末登録、通知許可要求、実送信は未実施。
- 本番Apps Scriptのデプロイ、`PUSH_SENDER_URL` の設定、mainへのマージ、GitHub Pagesへの公開は行わない。
- iPad Edge PWAでのWeb Push対応は未確認であり、対応済みと扱わない。
