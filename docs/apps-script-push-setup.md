# Google Apps Script 設定メモ（準備用）

このファイルは送信処理の試作です。まだデプロイ・本番接続しないでください。

## 設計
- ブラウザからApps Scriptへは隠しiframeのフォームPOSTを使います。iframeの応答やpostMessageは読み取らず、Apps Scriptが通知ドキュメントへ送信状態を書き込み、ブラウザはFirestoreのonSnapshotで結果を確認します。通常のfetch/CORSや送信元Window判定には依存しません。
- Apps ScriptはFirebase IDトークンをIdentity Toolkitのaccounts:lookupで検証し、アカウント停止状態も確認します。
- 送信者と対象者のstudents/{uid}、対象notifications/{notificationId}を、送信者のIDトークンでFirestore REST APIから取得します。通知ドキュメントのtarget・pushRequestId・title・messageがリクエストと一致することを確認し、既存Firestore Security Rulesの管理者権限で同じ通知ドキュメントへ状態を書き込みます。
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

通信経路の診断（FrameProbe）は実施済みです。OneSignal Web SDK v16のページ側初期化・端末登録UI・UID紐づけ・ログアウト解除処理も準備ブランチへ実装済みですが、実機検証はまだです。Apps Scriptから最上位ページへの応答到達は確認できましたが、イベントの送信元Windowは外側iframeと一致しませんでした。そのため、postMessageによる応答受信は採用せず、現在のbridgeは隠しiframeへのHTTPSフォームPOSTを起動にだけ使い、送信結果はFirestoreの状態記録で確認する方式です。FrameProbeのURLを実送信用URLとして使わないでください。

次に必要なのは、実送信用コードを診断用とは別のApps Scriptプロジェクトへ配置し、テスト用OneSignalアプリと接続して、実際のフォームPOST・Firestore状態更新を検証することです。
1. OneSignal側でWeb PushサイトURLを https://81st100hikitsugi.github.io に設定する。
2. Apps Scriptを「ウェブアプリ」としてデプロイする。実行ユーザーはスクリプト所有者、アクセス権は「全員」。公開URL自体は秘密ではないが、Firebase IDトークンと管理者判定が必須。
3. Apps Scriptのコードを第三者と共有しない。REST APIキーをソースコード・GitHub・画面へ貼り付けない。
4. 実送信コードを別のApps Scriptプロジェクトへ配置し、必要なスクリプトプロパティを設定する。診断用FrameProbeとは混在させない。
5. テスト用OneSignalアプリ・テストアカウントで、隠しiframeのPOSTが届き、FirestoreのpushStatusが更新されることを確認する。
6. 既存のService WorkerとOneSignal Web SDKの統合方式を公式仕様に沿って確定する。別のService Workerを同じアプリ範囲に重ねて登録しない。GitHub Pagesのプロジェクトサイトでは、`/` ではなく実際のアプリ配置パスをscopeに指定する。
7. 利用者本人が通知を許可した端末だけに届くこと、ログアウト時にOneSignalのユーザー紐づけを解除・切替することを確認する。

## テスト環境と本番環境の分離（2026-12-18追記）

- この文書の `https://81st100hikitsugi.github.io` は現在の本番GitHub Pagesオリジンを示す値であり、テスト環境へそのまま流用しない。テスト用公開先が別オリジンなら、OneSignal側にもそのテスト用サイトURLを登録する。
- 準備ブランチの `shared/onesignal.js` に設定されているApp IDは現在のOneSignalアプリのIDである。テスト環境では別途作成したテスト用OneSignalアプリのApp IDに差し替える。本番アプリの購読者・配信先と混在させない。
- Apps Scriptも `PushSender-production` と別にテスト用プロジェクトを作成し、テスト用OneSignal REST API Keyだけをテスト用Script Propertiesへ保存する。既存の本番用Script Propertiesや本番プロジェクトをテスト用に流用しない。
- テスト用WebアプリのURLはテスト用コードでのみ使用する。本番用 `PUSH_SENDER_URL` は空欄のまま保持する。
- GitHub Pagesの本番公開元は `main` のままとし、このリポジトリのPages公開設定をテストのために変更しない。テスト公開先は別リポジトリというだけでなく、**本番と異なるオリジン（ホスト名）**にする。同一所有者の別GitHub Pagesリポジトリは同じ `*.github.io` オリジンを共有するため、完全分離のテスト先として使わない。
- 組織管理者が用意した別ホスト名のHTTPS公開先を使う。別オリジンを用意できない場合は実機Pushテストを保留する。公開先の作成・組織設定は権限を持つ組織管理者が行う。
- 以上の分離が整うまでは、テスト送信・購読登録を実行しない。課金プランや支払い方法の登録は不要であり、Freeの範囲を超える設定へ進まない。

## 未解決・未検証
- 現状は管理者が通知作成画面から1人に送る想定。既存Firestore通知保存とPush送信の成否は別々に表示する必要がある。
- Apps Script側で1分あたり管理者20回の簡易制限を行う。重複送信の抑止はOneSignalの `idempotency_key` に任せる。呼び出し側は論理的な1回の通知につきUUID v4を1つだけ生成し、タイムアウト後の再試行でも同じIDを再利用する。通知ごとにIDを作り直すと重複抑止にならない。
- IDトークンはリクエスト中にのみ使用し、保存・ログ出力しない。
- 停止済みFirebaseアカウントからの送信は拒否する。
- 実送信テスト、OneSignal SDKの実機初期化、端末登録、既存Service Workerとの統合は未検証。ページ側のコードと専用workerファイルは準備ブランチに追加済み。
- Apps Script iframe経路の診断用コードは `apps-script/FrameProbe.gs`。必ず独立したテスト用プロジェクトで実行し、実送信コードやAPIキーを設定しない。
- OneSignalの通知作成APIはUUID v4形式の `idempotency_key` を受け付け、同じキーの重複要求を30日間抑止する仕様。送信処理を組み込む際は、Firestore通知ドキュメントの作成時にUUID v4を一度だけ発行して保存し、Push再試行でもその値を渡す。
- この試作コードは静的レビューとテスト環境での検証が必要。本番利用可能と判断する前に、失敗時の再送・二重送信・権限剥奪直後の挙動を確認する。

## 既存PWAへの統合方針（準備ブランチ実装後の確認事項）
- 現行の `service-worker.js` は通常のclassic Service Workerで、`addEventListener` を使う構成。OneSignal v16のworker SDKは `importScripts("https://cdn.onesignal.com/sdks/web/v16/OneSignalSDK.sw.js")` で読み込む方式が公式移行ガイドに記載されている。
- 既存の `service-worker.js` にはOneSignalの `importScripts` を追加しない。OneSignal専用workerを `push/onesignal/OneSignalSDKWorker.js` に分離した。SDKのpushイベント処理と既存root workerのinstall/activate/fetch処理が別scopeで共存するか実機確認する。
- OneSignal初期化時の `serviceWorkerPath` と `serviceWorkerParam.scope` は、アプリの配置先から動的に決める。GitHub Pagesのプロジェクトサイトではアプリがドメイン直下ではなくリポジトリ名のサブパスに置かれるため、`/` を固定値にしない。たとえば共通モジュールの `import.meta.url` を基準に `service-worker.js` のURLとアプリルートのpathnameを解決する。
- ページ側のユーザー識別は通知一覧ページで行う。ログイン済みユーザーのプロフィール確認後に購読済み端末だけ `OneSignal.login(user.uid)` で紐づける。共通ログアウト処理ではFirebaseの `signOut` より前に `OneSignal.logout()` を試みる。SDKを全ページで初期化しないことで通常ページへの影響を抑える。
- SDKの初期化と通知許可要求は分ける。ページ表示時に許可ダイアログを自動表示せず、利用者が明示的に「通知を有効にする」を押したときだけ許可を求める。
- `PUSH_SENDER_URL` は実送信用Apps Script WebアプリのURLを指す。診断用FrameProbe URLを指定しない。OneSignalのサイトURL・worker URL・scopeは、実際に公開されているPages URLと一致させる。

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
- Apps Script Webアプリをiframeに埋め込む方式について、ALLOWALL指定だけで全ブラウザ・全アカウントでの動作が保証されるわけではない。FrameProbeでは最上位ページへの応答到達を確認した一方、event.sourceは外側iframeと一致しなかった。現在のbridgeはpostMessageを使わないため、この送信元照合には依存しない。
- FrameProbeの診断結果は、実送信用PushSender.gsによるフォームPOST処理、Firebase IDトークン検証、Firestore状態更新の成功を証明するものではない。これらはテスト用OneSignalアプリを使った別プロジェクトでの実機検証が必要。

## Firestore結果記録方式への変更（2026-12-18）

- Apps Script応答のpostMessageは採用しない。診断で最上位ページへのメッセージ到達は確認できたが、event.sourceと外側iframeの関係を安全に照合できなかったため。
- 実送信処理は、隠しiframeへのHTTPSフォームPOSTで起動する。Apps Scriptは応答本文に認証情報を含めず、親ページも応答を読み取らない。
- Apps ScriptはFirebase IDトークンを検証し、isAdmin=trueを確認する。さらに対象通知ドキュメントのtarget、pushRequestId、title、messageがPOST内容と一致することを確認してからOneSignalへ送る。
- 送信状態は同じnotifications/{notificationId}へpushStatus、pushCode、pushProviderId、pushUpdatedAtとして記録する。既存Firestoreルールでは管理者のみ更新可能。
- 状態値はqueued / sending / accepted / no_device / failed / unknown / not_configured。unknownはOneSignal側の受付結果を確定できない状態で、自動再送しない。acceptedはOneSignal APIが要求を受け付けた意味であり、端末で表示された保証ではない。
- Firestoreへの初期登録が成功した後にPush依頼を行う。Push処理に失敗しても通知一覧の記録は残す。
- admin_notifications_create.htmlのPUSH_SENDER_URLは現在空欄。実送信用Apps Scriptを準備・検証するまで、画面は従来どおり通知一覧への登録だけを行う。診断用URLをここへ設定しない。
- Apps Scriptは送信前に通知ドキュメントの内容を照合し、同じUUID v4のrequestIdをOneSignalのidempotency_keyへ渡す。再試行時は同じ通知ID・requestIdを再利用する設計とする。
- Apps Scriptは利用者のIDトークンでFirestoreを読み書きするため、サービスアカウント秘密鍵は不要。IDトークンはPOST中だけ扱い、ログ・Script Properties・URLへ保存しない。
- 隠しiframeのPOST送信後、ブラウザはFirestoreのonSnapshotで状態を確認する。60秒以内に終端状態が確認できない場合は「結果未確認」と表示し、Push成功・失敗を推測しない。
- この方式でも、実際のApps Script実送信プロジェクトでPOSTが実行されること、ALLOWALLを含むiframe応答が各ブラウザで許可されること、Firestore状態が更新されることを実機で確認する必要がある。

## OneSignal初期作成時の無料プラン限定チェック（2026-12-18）
1. OneSignalの新規アカウント作成画面から開始し、プラン選択が出た場合は **Free / $0** のみを選ぶ。
2. Web Push用のアプリを作成する。Mobile Push、In-App、SMS、メール配信は今回の実装対象にしない。
3. WebサイトURLはGitHub Pagesのオリジン `https://81st100hikitsugi.github.io` を指定する。実際のアプリは `/81st100attendance-system/` 以下にあるため、Service WorkerのURLとscopeはこのサブパスを含めて後で設定する。
4. 作成後にApp IDを控える。REST API Keyは秘密情報なので、チャット・GitHub・この文書へ記載しない。Apps Scriptのスクリプトプロパティだけに保存する。
5. 支払い方法の登録、Growthへのアップグレード、課金トライアルの開始は行わない。画面上でFreeプランのまま進められない場合は作業を中断して確認する。
6. FreeプランのWeb Pushは1回の送信あたり最大10,000購読者。想定利用者40人規模では十分な余裕がある見込み。ただし端末単位の購読者数であり、利用者数と端末数は一致しない。
7. Freeプランの1,000 MAU制限はMobile Push / In-App Messaging向けであり、Web Pushは対象外。今回の設定でMobile Pushを有効化しない。

料金・上限の確認先（作成直前にも再確認）：
https://onesignal.com/pricing/

## 準備ブランチのページSDK実装（2026-12-18）

- `shared/onesignal.js` がWeb SDK v16を読み込み、GitHub Pagesのアプリサブパスに合わせた専用worker URL / scopeを指定する。
- SDKは通知一覧ページでのみ初期化し、初期化には15秒のタイムアウトを設けた。失敗時もFirestore通知一覧を継続する。
- 通知許可要求は利用者がボタンを押したときだけ行う。SDK準備完了まではボタンを無効にする。
- SDK/CDN、Service Worker、通知許可、UID連携、ログアウト解除は実機で未検証。Apps Script Webアプリは未デプロイで、Push送信URLは空欄のまま。
