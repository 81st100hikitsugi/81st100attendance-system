# プッシュ通知導入計画（準備段階）

## 目的
既存のFirestore通知一覧を維持したまま、管理者が通知を作成したときに、対象利用者の登録済み端末へWeb Pushを送る。

想定規模：利用者最大40人、通知は最大約100件/日。無料枠・実行上限は導入時点で再確認する。

## 採用候補
- OneSignal：Web Push配信と端末購読管理
- Google Apps Script：管理者の送信要求を検証し、OneSignal APIへ中継
- Firebase Authentication / Firestore：既存ログイン、管理者判定、通知履歴

## セキュリティ方針
1. OneSignal REST APIキーをGitHub PagesのHTML/JavaScriptへ絶対に置かない。
2. Google Apps ScriptのスクリプトプロパティにOneSignal APIキーを保存する。
3. Firebaseサービスアカウント秘密鍵はこの方式では使用しない。Firestoreの読み書きは検証済み管理者のFirebase IDトークンで行う。
4. Apps Scriptは受け取ったFirebase IDトークンを検証し、Firestore Security Rulesを通じて送信者のstudents/{uid}.isAdmin == trueを確認する。
5. Apps ScriptはOneSignal REST APIキーをスクリプトプロパティから読み取り、送信対象を指定UID 1人に限定する。サービスアカウント秘密鍵は使わない。
6. OneSignal側ではFirebase UIDをexternal_idとして端末と紐づける。
7. 既存notificationsコレクションとemployee_notifications.htmlの通知一覧は維持する。
8. 端末登録は利用者本人がログインした状態で、本人が操作したときだけ通知許可を求める。ログアウト時のOneSignalユーザー切替・解除動作も確認する。

## 重要な設計上の注意
- 現在の試作は、管理者のブラウザからApps Script Webアプリへ隠しiframe経由でHTTPSフォームPOSTし、Apps Scriptがその場でOneSignalへ送る方式。送信結果はFirestoreの通知ドキュメントへ書き戻し、画面はonSnapshotで確認する。時間主導トリガーや独立したFirestore送信キューは実装しない。
- Apps Scriptの内部iframe構造によりpostMessageの送信元Windowを安全に照合できなかったため、応答メッセージ方式は不採用。隠しiframeのPOSTを起動手段に限定し、Firestoreの状態記録を結果経路にする。実機テストが通るまで本番接続しない。
- Apps ScriptのLockServiceでレート制限カウンター更新を保護し、OneSignalの `idempotency_key` で重複送信を抑える。論理的な1回の通知につきUUID v4を一度だけ発行し、Firestore通知ドキュメントに保存する。タイムアウト後も同じIDで再試行する。OneSignalの重複抑止期間は30日であり、端末への到達そのものを完全に一回だけ保証するものではない。
- 送信失敗・処理中断時の再送は、重複通知を避ける運用を決めてから実装する。
- 通知のFirestore保存とプッシュ配信は別々の結果として扱う。Firestore保存成功・Push失敗を画面で区別する。
- OneSignalへの端末登録情報送信について、利用者向けに外部サービス利用を明示する。

## 実装前に必要な設定
- 完了：OneSignalアプリ作成とWeb Push設定（App ID、REST API Key）。REST API KeyはApps Script Script Properties内にのみ保存する。
- OneSignal側でGitHub Pagesの正確なサイトURLが許可ドメインとして登録されていることを実機テスト前に再確認する。
- 完了：本番用Apps Scriptプロジェクトを作成し、Firebase Web API Key、Firebase Project ID、OneSignal App ID、OneSignal REST API KeyをScript Propertiesへ保存。Webアプリとしてのデプロイは未実施。
- Apps Script Webアプリをデプロイし、Firebase IDトークン検証と管理者判定が機能することを確認
- 既存のroot Service Workerを変更・置換しない。OneSignal公式の既存PWA向け案内に従い、OneSignal専用workerをアプリ配下の `push/onesignal/` に分離し、専用scopeで登録する。
- iPadOS/Edge PWA、Android、PCの対応範囲を実機確認

## 実装順序
1. 準備ブランチでFirestore結果記録方式の送信中継コードと既存Firestoreルールの整合性を静的レビューする。
2. OneSignalアプリとApps Scriptをテスト用として作成し、秘密情報はチャットやGitHubへ貼らず各サービス内に設定する。
3. 既存Service Workerとの統合方法を確定し、端末登録だけを限定テストする。
4. 利用者本人が明示的に許可した端末だけをUIDへ紐づける。
5. 管理者の通知作成画面では、Firestore通知保存とPush送信を別処理・別結果として表示し、送信状態は通知ドキュメントから確認する。
6. テスト用利用者・端末で送信、失敗、重複、ログアウト・再ログインを検証する。
7. PC・スマホ・iPadの実機確認後に本番ブランチへ反映する。

## 現在の状態
- 準備ブランチを作成済み。
- mainブランチ・公開サイト・本番Firestoreルールには変更を加えていない。準備ブランチでは通知作成画面、送信ブリッジ、Apps Script試作、Service Workerのキャッシュ対象を更新済み。PUSH_SENDER_URLは空欄のため実送信は無効。
- OneSignal App IDとREST API Keyは作成済み。App IDは準備ブランチのSDK設定に使用し、REST API Keyは本番用Apps ScriptのScript Propertiesだけに保存。Apps Script WebアプリURLは未デプロイのため未設定。Firebaseサービスアカウントはこの試作方式では不要。
- iPad Edge PWAでのWeb Push受信は未検証。

## Service Worker統合メモ（調査結果）
- OneSignal Web SDK v16は、ページ側で `OneSignalSDK.page.js` を読み込み、`OneSignalDeferred` 経由で初期化する。ユーザー識別は `OneSignal.login(firebaseUid)` / `OneSignal.logout()` を使う。
- OneSignalの移行ガイドは、worker側に `importScripts("https://cdn.onesignal.com/sdks/web/v16/OneSignalSDK.sw.js")` を読み込む方法と、`serviceWorkerPath` / `serviceWorkerParam` によるカスタムworker指定を案内している。
- このサイトはすでにroot scopeの `service-worker.js` を使っている。OneSignal公式の現行セットアップでは、既存PWA workerと競合させないため、OneSignal workerをサブディレクトリへ分離できる。今回の準備ブランチでは `push/onesignal/OneSignalSDKWorker.js` を追加し、`serviceWorkerPath` と `serviceWorkerParam.scope` で専用パス・scopeを指定する。既存root workerは変更しない。専用scopeでの購読・受信が実機で成立するかはテストが必要。
- 通知許可の要求はページ表示直後に自動実行せず、利用者が「通知を有効にする」操作をしたときだけ行う。

## OneSignal Web SDK v16の公式移行情報を反映
- v16のページSDKは `https://cdn.onesignal.com/sdks/web/v16/OneSignalSDK.page.js` を読み込み、`OneSignalDeferred.push(async (OneSignal) => { await OneSignal.init({...}); })` で初期化する。
- v16では端末IDの旧方式ではなく、Firebase UIDを `OneSignal.login(uid)` でexternal_idとして紐づけ、ログアウト時は `OneSignal.logout()` を使う。
- OneSignal専用workerは `https://cdn.onesignal.com/sdks/web/v16/OneSignalSDK.sw.js` を `importScripts` で読み込む。既存PWA workerがある場合は、OneSignal公式セットアップの案内に従って別ディレクトリへ置き、Custom Codeの `OneSignal.init()` で `serviceWorkerPath` と `serviceWorkerParam.scope` を指定する。
- 現行PWAのroot workerは維持し、OneSignal専用workerを `push/onesignal/OneSignalSDKWorker.js` に分離する。OneSignalの専用scopeはアプリのGitHub Pagesサブパスを基準に `push/onesignal/` とし、root scopeへの拡張やHTTPレスポンスヘッダー変更には依存しない。専用scopeでのSDK初期化・購読・通知受信はテスト端末で検証する。
- 公式移行ガイド: https://github.com/OneSignal/OneSignal-Website-SDK/blob/main/MIGRATION_GUIDE.md

## 共通認証・Service Workerの統合設計メモ
- `shared/auth.js` がFirebase認証状態と `students/{uid}` プロフィール確認を共通化する。OneSignalの `login(uid)` は通知一覧ページでプロフィール確認後に実行し、SDKを他ページへ読み込まない。
- ログアウトはFirebase `signOut` の前にOneSignal `logout()` を完了させる。既存のログアウト呼び出し元をすべて調査してから共通化し、未対応の経路を残さない。
- `index.html` は共通 `requireUser` を経由せず認証状態を確認してホームへ遷移するため、ログイン状態の復元時に二重ログイン・アカウント切替が起きないかもテストする。
- 現在の `service-worker.js` はclassic workerで、PWAのキャッシュ処理を担う。OneSignal公式の既存PWA向け案内に従い、別scopeの専用worker `push/onesignal/OneSignalSDKWorker.js` を使用する。既存root workerのinstall/activate/fetchやオフライン表示は変更しない。専用scopeでのPush購読・受信を実機確認する。
- GitHub PagesのプロジェクトサイトではアプリのURLにリポジトリのサブパスが含まれる。OneSignalの `serviceWorkerPath` / `serviceWorkerParam.scope` は `import.meta.url` 等からアプリルートを動的に解決し、`/attendance-system/` のようなドメイン直下以外の配置にも対応させる。
- SDK初期化は行っても通知許可は自動要求しない。利用者本人の明示操作でのみ許可要求・購読を行う。

## ログイン・ログアウト経路の監査（2026-12-18）
- 統合アプリの通常ページ（ホーム・出勤・木材・学習）は shared/auth.js の requireUser / requireAdmin を使ってプロフィールを確認する。shared/app-shell.js 自体はログアウト処理を持たない。
- 通常のログアウトボタンは home.html にあり、shared/auth.js の共通 logout("./index.html") を呼ぶ。共通 logout はFirebase signOut前にOneSignal logoutを試みる。
- index.html にある直接のFirebase signOut は、ログイン後に students/{uid} が存在しない不正なアカウント状態を解消するための処理。プロフィール確認前なので、OneSignalのユーザー紐づけを解除する必要があるログアウト経路とは分けて扱う。
- learning-info-site/public/js/top.js と learning-info-site/public/js/subject.js には旧学習情報サイト用のFirebaseログアウト処理が残る。一方、現在の統合画面 learning/index.html と learning/js/ には独立したログアウト処理は見つからなかった。旧サイトのページが公開導線から到達可能かを確認し、不要なら後続の整理対象とする。
- tablet.html は匿名認証の状態監視を行うが、通常利用者のOneSignal UIDログイン経路ではない。旧 admin.html / user.html にも認証状態監視が残るため、現行統合アプリの入口として使われていないことを確認してから整理する。
- OneSignal初期化・UID連携・明示的な通知許可UIは準備ブランチに実装済み。通知一覧ページだけでSDKを初期化し、15秒で初期化タイムアウトとして扱う。実機での動作は未検証。

## 送信中継の追加確認（2026-12-18）
- Apps ScriptのURL Fetch上限は個人アカウントで20,000回/日。現行案は通常1通知につき概ね7回のURL Fetch（Firebase Auth照合1回、プロフィール取得2回、通知取得1回、送信中状態の更新1回、OneSignal送信1回、最終状態の更新1回）を行うため、100通知/日なら約700回/日が目安。上限は変更され得るため導入前に再確認する。
- FrameProbeではApps Scriptから最上位ページへの応答到達を確認したが、event.sourceは外側iframeと一致しなかった。postMessage応答方式は採用せず、現在のbridgeは隠しiframeへのHTTPSフォームPOSTのみを起動し、Firestore状態記録を結果経路にする。
- FrameProbeの診断は完了しているが、実送信用PushSender.gsによるフォームPOST、Firebase IDトークン検証、Firestore状態更新は未検証。ALLOWALL指定だけで各ブラウザのiframe動作が保証されるわけではないため、実送信用コードを別のApps Scriptプロジェクトで実機確認する。
- Apps Script受信処理には10,000文字の入力上限とJSON形式チェックを追加した。CacheServiceの回数制限は早期消去される可能性があるため補助的な負荷抑制とし、認証・管理者権限の検証の代わりにはしない。

## 実機検証チェックリスト
- iframe通信・Service Worker・端末別確認の具体的な手順は `docs/push-notifications-device-test-plan.md` にまとめる。
- 同チェックリストの合格前に、GAS送信ブリッジやOneSignal SDKを有効化しない。

## Firestore結果記録方式への更新（2026-12-18）

- 診断結果ではtop.postMessageの到達は確認できたが、event.sourceと外側iframeの関係を安全に照合できなかった。このためpostMessageを使った応答方式を廃止。
- shared/push-bridge.jsは隠しiframeへHTTPSフォームPOSTを行うだけとし、iframeの応答本文やmessageイベントを読み取らない。
- Apps ScriptはFirebase IDトークンを検証し、送信者のstudents/{uid}.isAdminがtrueであることを確認。対象通知ドキュメントのtarget・pushRequestId・title・messageもPOST内容と一致させる。
- Apps Scriptはnotifications/{notificationId}へpushStatus・pushCode・pushProviderId・pushUpdatedAtを書き戻す。Firestoreルールでは管理者だけがnotificationsを更新できる。
- 管理者画面はonSnapshotで状態を確認する。OneSignal APIの受付をacceptedとし、端末への実際の到達・表示とは区別する。
- PUSH_SENDER_URLは未設定のまま。診断用URLを実送信用として使わない。実送信用GASとテスト用OneSignalアプリの実機確認が済むまでは、画面は通知一覧登録だけを行う。
- OneSignal SDK初期化・端末登録UI・UID紐づけ処理・ログアウト解除処理を準備ブランチに実装済み。ただし実機検証前であり、購読・受信・実送信は未確認。main・公開サイト・本番Firestoreルールへの変更も行っていない。

## 送信結果の保存失敗と状態の区別（2026-12-18）
- OneSignal APIの結果判定とFirestoreへの結果書き込みを別のエラー処理に分離した。
- OneSignalが受付けた後にFirestoreへの状態保存だけが失敗した場合、`failed` に上書きしない。通知ドキュメントは `sending` のまま残る可能性があり、これは「送信失敗」ではなく「結果未確定」として扱う。
- この区別により、Firestore書き込み障害を理由に利用者へ誤った失敗表示を行い、安易な再送で重複通知を起こすリスクを減らす。


### 2026-12-18: 不確定な送信結果の扱い
- OneSignalへのHTTP要求中に通信例外が発生した場合、またはHTTP 5xxの場合は、受理・未受理を断定できないため `pushStatus=unknown` / `PROVIDER_RESULT_UNKNOWN` として記録する。
- 明示的なHTTP 4xx拒否は `failed` / `PUSH_PROVIDER_REJECTED` とする。
- `unknown` は自動再送しない。同一の `idempotency_key` を維持した照合・再試行設計を確立するまで、管理者による確認対象とする。


## OneSignal無料プランの確認（2026-12-18）
- OneSignal公式料金表ではFreeプランのWeb Pushは1回の送信あたり最大10,000購読者。今回の想定規模（最大40人）では人数上限に十分な余裕があり、Web Pushだけを使う限り有料Growthプラン（月額$19〜）へ移行する必要はない見込み。
- 2026年9月以降に案内されているFreeプランの1,000 MAU制限はモバイルPush / In-App Messaging向けで、Web Pushは対象外と説明されている。
- 本構成ではOneSignalのWeb Pushのみを使い、Mobile Push・In-App・SMS・有料機能を有効化しない。契約・請求設定を進めず、無料プランの範囲を超える表示が出た場合は作業を止めて確認する。
- 料金・上限は変更され得るため、実際にアプリを作成する直前に公式料金表を再確認する。
- 公式料金表: https://onesignal.com/pricing/
- 公式Freeプラン変更説明: https://onesignal.com/blog/whats-changing-on-onesignals-free-plan/

## OneSignalページSDK・利用者の明示登録（2026-12-18）

- `shared/onesignal.js` を追加し、OneSignal Web SDK v16の初期化、明示的な通知許可、Firebase UIDとの紐づけ、ログアウト解除を共通化した。
- SDKは通知一覧ページでのみ初期化し、他ページへの外部SDK読み込みを避ける。通知一覧の読み込み前に初期化を待たせず、SDK/CDNが利用できない場合も既存Firestore通知は継続する。通常ページのログアウト時だけ必要に応じてSDKを初期化して解除する。
- 通知許可は通知一覧ページの「この端末で通知を有効にする」ボタンを押した場合だけ要求する。ページ表示だけでは許可ダイアログを出さない。
- OneSignalのPushSubscriptionがoptedInのときだけFirebase UIDをexternal_idとして紐づける。別アカウントでログインした場合、購読していなければ以前のOneSignalログインを解除する。
- 共通 `logout()` はFirebase signOutより前にOneSignal logoutを試みる。OneSignal側で失敗してもFirebaseログアウトを止めない。
- GitHub Pagesのプロジェクトサブパスに対応するよう、worker URLとscopeは `import.meta.url` を基準に解決する。
- この変更は準備ブランチ内の静的実装。SDKの実機初期化、専用workerの登録、通知許可、UID紐づけ、ログアウト切替、iPad Edge PWAでの受信は未検証。本番送信URLは空欄のまま。

## SDK読み込み範囲の見直し（2026-12-18）

- OneSignal SDKを全ログインページで初期化すると、通知を使わない出勤・木材・学習ページでも外部SDKと専用worker登録が走り、PWAの表示速度・通信量に影響する可能性がある。
- SDK初期化とUID同期は通知一覧ページだけに限定した。通知一覧ページでSDK準備が完了するまで通知許可ボタンを無効にし、利用者のクリック時に初期化待ちでユーザー操作の有効期間を失うリスクを抑える。
- 通常ページではOneSignal SDKを読み込まない。共通ログアウト時だけ解除のためSDKを初期化する。通知一覧ページを開いていない別アカウントは端末に自動紐づけされないため、必要な利用者は通知一覧ページで端末登録状態を同期する。

## 通知一覧の表示速度・ログアウト処理の追加調整（2026-12-18）

- OneSignal初期化を通知一覧ページ内の非同期処理にし、共通ヘッダーとFirestore通知一覧の表示を待たせない。
- SDK初期化中は通知登録ボタンを無効にし、準備完了後に有効化する。SDK初期化に失敗してもFirestore通知は表示する。
- 通常ページではOneSignal SDKを読み込まない。ログアウト時は、端末ストレージの利用可否に依存せずOneSignal logoutを試みてからFirebase signOutを行う。ログアウト操作は頻度が低いため、アカウント切替時の誤配信防止を優先する。
- 通知登録成功時はボタンを無効のままにし、二重クリックによる再登録を避ける。

- SDK初期化は最大15秒でタイムアウトし、失敗時もFirestore通知一覧の表示を継続する。通知許可ボタンはSDK準備完了まで無効にする。

## 管理者画面のローカル送信失敗処理（2026-12-18）

- Firebase IDトークン取得またはブラウザからApps ScriptフォームPOSTを開始できなかった場合、Firestore通知レコードは残したまま、送信状態を `failed / CLIENT_SUBMIT_FAILED` に更新する。
- この経路では状態監視タイマーとFirestore listenerも解除し、後からタイムアウト表示でメッセージが上書きされないようにした。
- Apps ScriptへPOSTを開始した後の結果不明は従来どおり `unknown` / タイムアウトとして扱い、安易な再送はしない。


## 追加静的確認（2026-12-18）

- Apps ScriptのOneSignal応答判定を修正。HTTP 200で `id` が明示的な空文字列の場合だけ `no_device` とし、JSON不正・id欠落・型不正・UUID形式不正は `unknown` として自動再送しない。
- OneSignal SDKの初期化処理について、`OneSignal.init()` 開始後のタイムアウト・失敗で同一ページ内の二重初期化が起きないようにした。初期化開始前のSDK読込失敗のみ再試行可能。初期化開始後に失敗した場合はページ再読み込みを再試行境界とする。
- Firestore REST APIはFirebase IDトークンをBearer認証として受け付け、Firebase IDトークンによるリクエストはFirestore Security Rulesで権限判定されることを公式資料で再確認。現在のApps Script設計はサービスアカウント鍵を使わず、このルール判定を通す。
- URL Fetchの通常使用量は1通知あたり概ね7回、100通知/日で約700回/日と再計算。Google Apps Script個人アカウントの現行上限20,000回/日より十分小さい見込みだが、上限変更の可能性があるため運用開始時に再確認する。
- これらは静的レビュー・設計確認。OneSignal実応答、Apps Scriptデプロイ、Firestore REST読み書き、実機通知、iPad Edge PWAは未検証。


## ブラウザー許可とPush購読の明示的な分離（2026-12-18）

- OneSignal v16の公式APIでは、`Notifications.requestPermission()` はブラウザーの通知許可を要求し、`User.PushSubscription.optIn()` はPush購読を開始する別APIである。
- `shared/onesignal.js` の登録処理を修正し、利用者のボタン操作からブラウザー許可を要求し、許可状態が `granted` の場合だけ `optIn()` を実行する。
- `optIn()` 後に `optedIn === true` を確認できた場合だけFirebase UIDをOneSignalへ紐づける。許可拒否・購読不成立時は紐づけない。
- これはAPIの役割の違いを反映した静的修正。ブラウザー別の実際の購読成立は、分離したテスト環境で確認する。
- 公式仕様: https://github.com/OneSignal/OneSignal-Website-SDK/blob/main/MIGRATION_GUIDE.md


## 構文確認（2026-12-18）

- `shared/onesignal.js`、`apps-script/PushSender.gs`、`shared/push-bridge.js`、`service-worker.js`、`admin_notifications_create.html` と `employee_notifications.html` の各インラインmodule scriptについて、JavaScript構文の静的パース確認を実施し、すべて成功。
- module scriptは外部importを取り除いて構文パースし、`import.meta.url` はテスト用URLに置き換えて確認した。これは構文確認であり、ブラウザー実行・SDK通信・Apps Script実行・実機Pushの成功を意味しない。


## 追加静的監査（2026-12-18）

- `PushSender.gs` の処理順を再確認。Firebase IDトークン検証、アカウント無効確認、`students/{uid}.isAdmin === true` の確認、対象ユーザープロフィール確認、通知ドキュメントとの4項目照合を通過するまでOneSignal APIを呼び出さない。
- OneSignal送信前に `sending` を記録し、明示的な4xx拒否・設定不足等は `failed`、通信例外・5xx・不正な成功応答は `unknown` とする。OneSignal受付後のFirestore状態保存失敗を送信失敗に誤分類しない。
- レート制限カウンターは `LockService.getScriptLock()` で更新競合を抑え、`CacheService` を短期保存に使う。ただしCacheServiceの値は期限前に消える可能性があるため、この制限は補助的な負荷抑制であり、厳密なセキュリティ境界・監査用カウンターではない。認証・管理者判定を必須の防御として維持する。
- 管理者画面は送信開始前のローカル失敗を `CLIENT_SUBMIT_FAILED` として記録し、Apps Script POST後の状態はFirestore listenerで確認する。60秒時点で結果未確認を案内するが、送信結果を成功・失敗と断定しない。
- 通知一覧ページはOneSignal SDK準備に失敗してもFirestore通知一覧の読み込みを継続する。端末登録は明示ボタン操作時のみ許可を要求し、購読成立を確認してからUIDを紐づける。
- ログアウトではOneSignalのUID解除をFirebase signOutより先に試す。これはアカウント切替時の誤紐づけを避けるための順序であり、OneSignalの実機応答時間・失敗時の挙動はテスト環境で確認する。
- 今回の追加確認では、現時点で安全に修正すべき新たなコード不整合は確認できなかったため、動作未確認の本番経路に推測で変更を加えず、コード変更は行わない。
- これはソースコードと設計の静的監査。Apps Scriptの実行、Firestore RESTの実読み書き、OneSignal APIの実応答、iframe POST、端末購読・通知表示、iPad Edge PWAは未検証。
- Google公式資料：Apps Scriptの[Lock Service](https://developers.google.com/apps-script/reference/lock)、[Cache Service](https://developers.google.com/apps-script/reference/cache/cache-service)、[サービス別クォータ](https://developers.google.com/apps-script/guides/services/quotas)。クォータは変更され得るため、運用開始時に再確認する。


## 本番環境での段階的な初回確認方針（2026-12-18）

ユーザーの希望により、別テスト環境は用意せず、本番環境で管理者本人宛てから段階的に確認する方針へ変更した。旧来のテスト環境分離案よりこの方針を優先する。

- 初回の送信対象は管理者本人のUIDだけに固定する。管理者画面は `PUSH_SELF_TEST_ONLY=true` で対象一覧を本人に限定し、送信時にもUID一致を再検証する。
- 初回確認が完了するまでは、この制限を解除しない。少人数への拡大は別変更としてレビューする。
- 本番Apps Script `PushSender-production` はScript Properties設定済みだが、まだデプロイしていない。公開URLは `PUSH_SENDER_URL` に設定していない。
- Apps Scriptのデプロイ、GitHub mainへのマージ、GitHub Pages公開は別々に行い、各段階で確認する。現在は準備ブランチのみを更新し、main・公開サイト・本番Apps Scriptには変更を加えていない。
- OneSignal SDKの初期化と専用Service Worker登録は、通知一覧ページを開いた端末で発生する可能性がある。Push送信を行わない段階でも利用者側のブラウザー状態に影響し得るため、公開前に既存PWAの更新・キャッシュ・画面遷移を確認する。
- 初回は管理者本人の端末だけで通知許可を明示的に行い、OneSignal受付結果と端末表示をそれぞれ確認する。acceptedだけで配信完了とは判断しない。
- これは本番での段階的な動作確認であり、実機検証前のコードレビューだけで成功を保証するものではない。エラー・unknown・sending滞留時は自動再送や対象拡大をしない。
- 無料枠を維持し、有料プラン・支払い方法の登録を要求された場合は停止する。


## 送信準備モード（2026-12-18 方針更新）

ユーザーの希望により、今すぐ通知は送らず、後日送信を開始できるところまで準備する。別テスト環境は作成しない。以下を現在の優先方針とする。

- 管理者画面は `PUSH_SELF_TEST_ONLY=true` で管理者本人のUID以外を選べず、送信直前にもUID一致を確認する。
- `PUSH_SENDER_URL` は空欄のまま。Apps Script WebアプリURLをサイトへ接続しない。
- Apps Script側に `PUSH_SENDING_ENABLED` の fail-closed スイッチを追加。文字列 `true` のときだけOneSignal送信を許可し、それ以外（未設定を含む）は `disabled / SENDING_DISABLED` としてOneSignal APIを呼ばない。準備中の設定値は文字列 `false` とする。
- 管理者画面は `disabled` を送信停止中として表示する。
- 本番Apps Script `PushSender-production` には既存4プロパティが保存済みとの報告がある。新しいコードを配置する際に5つ目の `PUSH_SENDING_ENABLED=false` を追加する必要がある。秘密情報はチャットに入力しない。
- 最新のApps Scriptコードは `apps-script/PushSender.gs`。既存のApps Scriptエディタへ最新コードを反映し、Script Propertiesを確認してからWebアプリとしてデプロイする必要がある。こちらからユーザーのApps Scriptプロジェクトを直接編集・デプロイしたとは扱わない。
- デプロイ後も、GitHub側URLが空欄かつ送信スイッチがfalseなら、実際のPush送信は行われない。
- mainへのマージ・Pages公開・Apps Scriptデプロイ・送信スイッチ有効化は別々の操作。今の作業ではいずれも実施しない。
- 実機のOneSignal購読・通知受信・iframe POST・Firestore状態更新は未検証。送信準備完了と実機での動作確認完了を混同しない。
