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

## 現時点の設計判断（公式セットアップ確認後）

OneSignal公式の現行Web SDKセットアップでは、既存PWAがService Workerを使用している場合、OneSignal workerをサブディレクトリへ分離して競合を避ける方法が案内されている。

このリポジトリでは次の構成を採用する。

- 既存PWA worker: `service-worker.js`（root scope、変更しない）
- OneSignal worker: `push/onesignal/OneSignalSDKWorker.js`
- OneSignal workerの内容: `importScripts("https://cdn.onesignal.com/sdks/web/v16/OneSignalSDK.sw.js")`
- OneSignal初期化時に `serviceWorkerPath` と `serviceWorkerParam.scope` を指定し、GitHub Pagesのアプリサブパス配下の `push/onesignal/` を使用する。

専用scopeでのPush購読・受信が成立するかは実機で確認する。OneSignal workerが既存アプリページを制御する必要があると判明した場合も、root scopeへの拡張ヘッダーを設定できないGitHub Pagesの制約を踏まえ、既存PWA workerを壊さない代替案を再検討する。

## 次の検証順序

1. 本番とは分離した検証ブランチで、OneSignal専用workerをサブディレクトリに配置する。
2. ページ側で `serviceWorkerPath` と `serviceWorkerParam.scope` がGitHub Pagesの実際のアプリサブパス配下の `push/onesignal/` を指すことを確認する。
3. SDK初期化だけを確認し、通知許可は自動要求しない。
4. 利用者本人が明示的に操作した場合だけ購読を要求する。
5. 既存キャッシュ、画面遷移、オフライン動作が維持されることを確認する。
6. Windows Chrome / Edge、Android Chrome、iPad Safari、iPad Edge PWAを個別に確認する。

## 未実施・禁止事項

- このレビューに基づき、準備ブランチ `feature/onesignal-sdk-integration` に専用workerファイルと関連文書の更新を追加した。既存root workerとページ側初期化コードは変更していない。
- OneSignal SDK初期化、端末登録、通知許可要求、実送信は未実施。
- 本番Apps Scriptのデプロイ、`PUSH_SENDER_URL` の設定、mainへのマージ、GitHub Pagesへの公開は行わない。
- iPad Edge PWAでのWeb Push対応は未確認であり、対応済みと扱わない。

## 追加の再確認（2026-12-18）

- 現在の準備ブランチでは、既存のroot worker自体はOneSignal SDKを読み込んでいない。OneSignal専用workerは引き続き `push/onesignal/OneSignalSDKWorker.js` に分離されている。
- ただし、root workerファイルがmainから一切変更されていないという意味ではない。準備ブランチでは既存PWA側のキャッシュ名が `attendance-system-v92` へ更新され、`shared/push-bridge.js` が事前キャッシュ対象に追加されている。OneSignal workerをroot workerへ統合した変更ではない。
- `shared/onesignal.js` のworker URLとscopeは、同ファイルの `import.meta.url` からアプリルートを解決し、GitHub Pagesのリポジトリサブパス配下 `push/onesignal/` を指定する。
- Firestoreルール上、管理者は送信先の `students/{uid}` を読み取れ、通知の作成・更新もできる。一般ユーザーは自分宛て通知のみ読める。Apps Scriptの管理者確認と通知ドキュメント照合の前提に整合している。
- `shared/push-bridge.js` はHTTPSのGoogle Apps Script WebアプリURLだけを受け付け、iframe応答やpostMessageを利用しない。送信結果はFirestore状態で確認する。
- 静的確認では上記の分離と権限設計を確認したが、OneSignal SDKの初期化、専用workerの登録・購読、Apps Scriptの実送信、Firestore状態更新、端末への表示は依然として未検証。
- 本番のroot worker・GitHub Pages・Apps Scriptは変更していない。検証には本番と分離した公開先または組織管理者が用意したテスト環境が必要。


## 追加確認（2026-12-18・テストオリジンと初期化タイムアウト）

- OneSignal Web Pushアプリは登録したサイトオリジンに紐づく。テスト用OneSignalアプリを使う場合も、テスト公開先は本番と異なるホスト名にする。同じGitHub Pages所有者の別リポジトリは同じ `*.github.io` オリジンを共有するため、完全に独立した検証環境とはみなさない。
- 同一オリジンの別パスでは、ブラウザの通知権限・ストレージが共有される。PWAも同一オリジン上で複数構成にすると制約があるため、別オリジンを用意できない場合は実機Pushテストを保留する。
- `shared/onesignal.js` の初期化処理を再確認し、15秒タイムアウト後に遅れて到着したSDKコールバックが、再試行中の初期化と並行して `OneSignal.init()` を実行しないようガードを追加した。
- この修正は静的な競合対策であり、SDKの遅延ロード・再試行が実ブラウザで正しく動くことは未検証。
- テスト用公開先・OneSignalアプリ・Apps Scriptはそれぞれ専用にし、本番用App ID、REST APIキー、Apps Scriptプロジェクトをテストへ流用しない。


## 追加の送信処理レビュー（2026-12-18）

- Firebase公式REST API資料で、Firestore REST APIがFirebase Authentication IDトークンをBearerトークンとして受け付け、Firebase IDトークン認証時はFirestore Security Rulesで権限判定することを再確認した。現在のApps Scriptはこの方式を使い、サービスアカウント鍵やIAMによるルール迂回を行わない。
- Firestoreの通知状態PATCHは `updateMask` と `currentDocument.exists=true` を指定する。既存通知の状態フィールドだけを更新し、削除済み通知を誤って再作成しない設計。
- OneSignal APIのHTTP 200応答を再確認し、`id` が明示的な空文字列の場合だけ `no_device` と判定するよう修正した。JSON不正・応答空・id欠落・id型不正・UUID形式不正は `unknown` とし、受信端末なしと誤判定しない。
- OneSignal SDKの初期化タイムアウトについて、初期化処理がすでに開始された後に失敗・タイムアウトした場合、同一ページ内で二重に `OneSignal.init()` を開始しないようにした。初期化開始前のSDK読込失敗だけ再試行可能とし、初期化開始後の失敗はページ再読み込みを再試行境界とする。
- 送信処理の通常時URL Fetch回数を再計算した。Firebase Auth照合1回、プロフィール取得2回、通知取得1回、sending状態更新1回、OneSignal送信1回、最終状態更新1回で合計約7回/通知。100通知/日なら約700回/日で、現行のApps Script個人アカウント上限20,000回/日を下回る見込み。ただしGoogleは上限変更の可能性を明記しているため、運用開始時に再確認する。
- 上記はコード・公式仕様の静的確認。Apps Script Webアプリの実行、Firestoreルールを通した実際のREST読み書き、OneSignal応答、ブラウザ・端末での実送信は未検証。
