# Google Apps Script 設定メモ（準備用）

このファイルは送信処理の試作です。まだデプロイ・本番接続しないでください。

## 設計
- ブラウザからApps Scriptへは隠しiframeのフォームPOSTを使う想定です。Apps ScriptのHTML応答が親画面へpostMessageで結果を返します。通常のfetch/CORSには依存しません。
- Apps ScriptはFirebase IDトークンをIdentity Toolkitのaccounts:lookupで検証し、アカウント停止状態も確認します。
- 送信者と対象者のstudents/{uid}を、送信者のIDトークンでFirestore REST APIから取得します。既存Firestore Security Rulesの管理者権限を通過しない限り送信できません。
- Firebaseサービスアカウント秘密鍵は不要です。Firestoreへのアクセスは検証済み利用者のIDトークンで行います。
- OneSignal REST APIキーはApps Scriptのスクリプトプロパティにのみ保存します。
- 送信先はOneSignalのinclude_aliases.external_idでFirebase UIDを指定します。

## スクリプトプロパティ
Apps Scriptの「プロジェクトの設定」→「スクリプト プロパティ」に設定します。

| 名前 | 値 |
|---|---|
| FIREBASE_API_KEY | Firebase Web API Key（公開設定値） |
| FIREBASE_PROJECT_ID | attendance-system-eb7d1 |
| ONESIGNAL_APP_ID | OneSignal App ID |
| ONESIGNAL_REST_API_KEY | OneSignal REST API Key（秘密情報） |

## デプロイ前の確認

最初に必要なのは、OneSignalではなく**通信確認専用のApps Scriptプロジェクト**です。`apps-script/FrameProbe.gs` だけを貼り付けてテスト用Webアプリとしてデプロイし、iframeの応答経路を確認します。この段階ではOneSignalアプリ、Firebaseキー、実ユーザー情報は不要です。診断コードは認証情報を扱わず、実送信コードと同じプロジェクトへ混在させないでください。

通信確認が合格した後に限り、別段階として次を設定します。
1. OneSignal側でWeb PushサイトURLを https://81st100hikitsugi.github.io に設定する。
2. Apps Scriptを「ウェブアプリ」としてデプロイする。実行ユーザーはスクリプト所有者、アクセス権は「全員」。公開URL自体は秘密ではないが、Firebase IDトークンと管理者判定が必須。
3. Apps Scriptのコードを第三者と共有しない。REST APIキーをソースコード・GitHub・画面へ貼り付けない。
4. APP_ORIGINを本番ページのoriginと一致させる。
5. 隠しiframeの応答とpostMessageが実ブラウザで機能するか、テスト用OneSignalアプリで検証する。
6. 既存のService WorkerとOneSignal Web SDKの統合方式を公式仕様に沿って確定する。別のService Workerを同じアプリ範囲に重ねて登録しない。GitHub Pagesのプロジェクトサイトでは、`/` ではなく実際のアプリ配置パスをscopeに指定する。
7. 利用者本人が通知を許可した端末だけに届くこと、ログアウト時にOneSignalのユーザー紐づけを解除・切替することを確認する。

## 未解決・未検証
- 現状は管理者が通知作成画面から1人に送る想定。既存Firestore通知保存とPush送信の成否は別々に表示する必要がある。
- Apps Script側で1分あたり管理者20回の簡易制限を行う。重複送信の抑止はOneSignalの `idempotency_key` に任せる。呼び出し側は論理的な1回の通知につきUUID v4を1つだけ生成し、タイムアウト後の再試行でも同じIDを再利用する。通知ごとにIDを作り直すと重複抑止にならない。
- IDトークンはリクエスト中にのみ使用し、保存・ログ出力しない。
- 停止済みFirebaseアカウントからの送信は拒否する。
- 実送信テスト、OneSignal SDK初期化、端末登録、既存Service Workerとの統合は未実施。
- Apps Script iframe経路の診断用コードは `apps-script/FrameProbe.gs`。必ず独立したテスト用プロジェクトで実行し、実送信コードやAPIキーを設定しない。
- OneSignalの通知作成APIはUUID v4形式の `idempotency_key` を受け付け、同じキーの重複要求を30日間抑止する仕様。送信処理を組み込む際は、Firestore通知ドキュメントの作成時にUUID v4を一度だけ発行して保存し、Push再試行でもその値を渡す。
- この試作コードは静的レビューとテスト環境での検証が必要。本番利用可能と判断する前に、失敗時の再送・二重送信・権限剥奪直後の挙動を確認する。

## 既存PWAへの統合方針（実装前の確認事項）
- 現行の `service-worker.js` は通常のclassic Service Workerで、`addEventListener` を使う構成。OneSignal v16のworker SDKは `importScripts("https://cdn.onesignal.com/sdks/web/v16/OneSignalSDK.sw.js")` で読み込む方式が公式移行ガイドに記載されている。
- テストブランチで共存を確認するまでは、実際の `service-worker.js` に `importScripts` を追加しない。SDKのpushイベント処理と既存のinstall/activate/fetch処理が同一worker内で問題なく動くことを確認する。
- OneSignal初期化時の `serviceWorkerPath` と `serviceWorkerParam.scope` は、アプリの配置先から動的に決める。GitHub Pagesのプロジェクトサイトではアプリがドメイン直下ではなくリポジトリ名のサブパスに置かれるため、`/` を固定値にしない。たとえば共通モジュールの `import.meta.url` を基準に `service-worker.js` のURLとアプリルートのpathnameを解決する。
- ページ側のユーザー識別は共通認証処理に集約する。ログイン済みユーザーのプロフィール確認後に `await OneSignal.login(user.uid)`、ログアウト処理ではFirebaseの `signOut` より前に `await OneSignal.logout()` を実行する。ログアウト処理の呼び出し元を先に洗い出し、OneSignalだけ解除されずにFirebaseユーザーが切り替わる経路を残さない。
- SDKの初期化と通知許可要求は分ける。ページ表示時に許可ダイアログを自動表示せず、利用者が明示的に「通知を有効にする」を押したときだけ許可を求める。
- `APP_ORIGIN` はpostMessageの送信元照合に使うorigin（scheme + host）であり、GitHub Pagesのサブパスを含むページURLとは別。OneSignalのサイトURL・worker URL・scopeは、実際に公開されているPages URLと一致させる。

## ログアウト経路の確認（2026-12-18）
- 統合アプリの通常ログアウトボタンは home.html から shared/auth.js の共通 logout() を呼ぶように変更済み。OneSignal連携を実装する際は、Firebase signOut() より先に OneSignal.logout() をここへ追加する。
- index.html の直接 signOut() は、ログイン後にユーザープロフィールが存在しない場合の後始末であり、OneSignalへのUID登録前に実行される。
- 旧 learning-info-site/public/js/top.js / subject.js には旧Firebase SDKのログアウト処理が残る。現行の統合学習画面とは別系統なので、公開導線の確認後に整理要否を判断する。
- shared/app-shell.js はログアウトを実行せず、各ページへログアウトURLを渡すだけ。tablet.html の匿名認証や旧 admin.html / user.html の認証監視は、通常ユーザーのOneSignal連携対象に含めない。
- この監査はリポジトリ内のHTML/JavaScriptを対象にした静的確認。実ブラウザでのログアウト・アカウント切替テストは未実施。

## 追加の静的レビュー（2026-12-18）
- Apps Scriptの受信JSONは10,000文字を上限にし、超過時はREQUEST_TOO_LARGE、不正JSONはINVALID_JSONとして拒否するようにした。
- CacheServiceによる1分間の送信回数制限は、キャッシュが期限前に消去される可能性があるため、厳密なセキュリティ境界ではなく補助的な負荷抑制として扱う。管理者権限の検証は毎回Firebase IDトークンとFirestoreルールで行う。
- Google Apps ScriptのURL Fetch上限は個人アカウントで20,000回/日。現在の送信案は認証確認1回、プロフィール確認2回、OneSignal送信1回の計4回程度/通知となるため、100通知/日なら概算400回/日。ただし、Googleの上限は変更される可能性があるため、運用開始前に公式の最新表を再確認する。
- Apps Script Webアプリをiframeに埋め込む方式について、2026年7月頃にALLOWALL指定にもかかわらず埋め込みが拒否される不具合報告がGoogle Issue Trackerにあり、検索時点では「Fixed」と表示されている。修正済み表示だけでは対象アカウント・ブラウザでの動作保証にならないため、iframe + postMessage方式は実ブラウザ検証を必須とし、成功するまで本番送信に使わない。
- HtmlServiceの応答が内部iframeを経由する場合、親ページ側のmessage event.sourceが外側iframeと一致するか、またpostMessageの送信先が最上位ページかを実機で検証する。現在のbridgeはその挙動を未検証であり、現段階では完成扱いにしない。
