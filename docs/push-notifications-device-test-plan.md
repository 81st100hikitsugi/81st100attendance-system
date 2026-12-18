# プッシュ通知・実機検証チェックリスト（準備用）

この文書は、OneSignal SDKと端末登録UIの本番導入に向けた確認手順です。別テスト環境は作らず、管理者本人宛ての初回確認から段階的に進めます。Apps Script URLは未デプロイのため未設定です。

## 0. 現在の作業範囲（送信準備・送信停止）

- 方針：別テスト環境を作らず、本番環境で段階的に確認する。ただし、現時点では通知を送信しない。
- GitHub作業対象は `feature/onesignal-sdk-integration`。main・公開サイトはまだ変更しない。
- GitHub側の `PUSH_SENDER_URL` は空欄のままにする。
- Apps Script側の `PUSH_SENDING_ENABLED` は文字列 `false` にする。未設定も送信停止として扱う。これにより、万一Apps Script Webアプリが呼ばれてもOneSignal APIは呼ばれない。
- 初回送信先は管理者本人だけに限定する `PUSH_SELF_TEST_ONLY=true` を維持する。
- Apps Script側でも `targetUid === adminUid` を強制する。ブラウザー側の選択UIを改変したPOSTでも、本人以外を対象にできないことをコードレビューで確認する。
- 2026-12-18の追加修正後は、既存のApps Scriptデプロイ版が古い可能性がある。実際にサイトへ接続する前に、最新 `PushSender.gs` を `PushSender-production` に反映し、新しいWebアプリバージョンをデプロイする。
- Apps Scriptの最新コードは `apps-script/PushSender.gs`。本番プロジェクト `PushSender-production` に反映する際は、秘密情報をチャット・GitHub・ソースコードに貼らない。
- デプロイ・mainへのマージ・Pages公開・送信スイッチ有効化は別操作。現在はどれも実施しない。
- 実機の購読・通知受信・iframe POST・Firestore状態更新は未検証。コード準備だけで送信成功とは判断しない。
- 組織アカウントの権限や年齢要件が関係する操作は、権限を持つ組織管理者が行う。制限を回避しない。

## 1. Apps Script POST・Firestore状態確認

### 1-A. 現在までに確認できたこと

- 診断用Apps ScriptへのフォームPOSTは実行され、`top.postMessage` の応答が最上位ページへ届くことを確認済み。
- `event.source === iframe.contentWindow` と `event.source.parent === iframe.contentWindow` はどちらもfalse。したがってpostMessageを本番の応答経路には使わない。
- 実送信ブリッジは応答メッセージを受け取らず、Apps ScriptがFirestoreの通知ドキュメントへ状態を書き込み、画面がonSnapshotで読む方式へ変更した。

### 1-B. 今回の送信停止状態で準備する項目

1. `PushSender-production` にGitHub準備ブランチの最新 `apps-script/PushSender.gs` を配置する。
2. Script Propertiesの4つの既存値を再確認し、5つ目の `PUSH_SENDING_ENABLED=false` を追加する。REST APIキーは画面・チャット・GitHubへコピーしない。
3. Apps Scriptをウェブアプリとしてデプロイする場合は、実行ユーザーをスクリプト所有者、アクセス権を「全員」とする。権限を持つ組織管理者が操作する。
4. デプロイURLは控えるが、サイト側 `PUSH_SENDER_URL` にはまだ設定しない。
5. Apps Scriptのコードが `PUSH_SENDING_ENABLED` の値が `true` 以外なら `disabled / SENDING_DISABLED` をFirestoreへ記録し、OneSignal APIを呼ばないことをコードレビューで確認する。
6. 実際の通知作成・POST・OneSignal送信は、この準備段階では実施しない。

### 1-C. 合格条件

- POSTがApps Scriptへ到達し、認証済みの管理者だけが処理を進められる。
- Firebase IDトークンが無効・期限切れ・非管理者の場合、OneSignal APIを呼び出さない。
- notificationId・target・pushRequestId・title・messageがFirestore上の登録内容と一致しない場合、送信しない。
- Apps Scriptが同じ通知ドキュメントへ送信状態を書き込める。
- ブラウザはFirestoreの状態だけを根拠に結果を表示し、iframe応答のmessageイベントを信用しない。
- Chrome / Edgeで同じ結果になり、iframeがブロックされた場合はPush結果を成功扱いしない。
- Firestore通知保存とPush送信の成否を分けて表示する。

### 1-D. 不合格時

- `pushStatus` がqueuedのままなら、送信POSTが届かなかった・認証前に失敗した・Firestore状態を書けなかった可能性があるため、成功扱いしない。
- `sending` のままなら処理中断または状態書き込み失敗の可能性があるため、再送前にOneSignal側の受付状態を確認する。
- タイムアウトだけを理由に新しいrequestIdを発行しない。同じ論理通知の再試行では同じUUID v4を再利用する。
- CORS回避、認証情報のURL埋め込み、postMessageの送信元チェック削除などで無理に接続しない。
- iframe POSTそのものが実機で安定しない場合は、別の中継方式を再設計する。
## 2. Service Workerの分離確認

まず現在のPWA workerと追加したOneSignal専用workerの配置を確認する。SDK初期化は準備ブランチで実装済みだが、公開環境での実行・実機登録はまだ行わない。

- 既存PWAの登録スクリプトが `service-worker.js` であること。
- 既存PWA workerのscopeがGitHub Pagesのプロジェクトサブパスに収まっていること。
- 既存PWA workerにOneSignalの `importScripts` やpushイベント処理を追加していないこと。なお、準備ブランチでは既存workerのキャッシュ名を `attendance-system-v92` に更新し、`shared/push-bridge.js` を事前キャッシュ対象へ追加している。したがって「既存workerファイルに一切変更がない」とは扱わず、v92での既存PWA動作（更新・オフライン表示・ページ遷移）も検証する。
- OneSignal専用workerが `push/onesignal/OneSignalSDKWorker.js` に配置され、公開URLから取得できること。
- OneSignal専用workerが既存PWA workerと異なる `push/onesignal/` scopeを使う設計であること。
- 画面遷移、オフライン時のキャッシュ表示、更新後の新worker有効化に既存の不具合がないこと。

OneSignal公式の既存PWA向け案内では、既存workerと競合させないためOneSignal workerをサブディレクトリへ分離できる。今回もこの方式を採用し、既存root workerへOneSignalの `importScripts` を追加しない。OneSignal SDKの `serviceWorkerPath` と `serviceWorkerParam.scope` はGitHub Pagesのアプリサブパスを含む正確なURLに設定する。専用scopeで購読・受信が成立するかは実機で確認する。


## 2-A. 本番環境での段階的な初回確認（方針変更：2026-12-18）

ユーザーの希望により、別のテスト公開先・テスト用OneSignalアプリ・テスト用Apps Scriptは作成せず、本番環境で段階的に確認する方針へ変更する。以下は旧テスト環境分離案に優先する。

- 本番のGitHub Pagesと本番OneSignalアプリを使用する。OneSignal App IDは公開情報だが、REST APIキーはApps ScriptのScript Propertiesから出さず、GitHub・HTML・チャットに記載しない。
- 本番Apps Scriptプロジェクト `PushSender-production` は、必要なScript Propertiesが設定済み。デプロイはまだ行っていない。URLを公開・設定する前に、コードと権限を最終確認する。
- 初回の確認は管理者本人の端末・本人のUIDだけを対象にする。準備ブランチの管理者画面には `PUSH_SELF_TEST_ONLY=true` の制限を設け、一覧にも管理者本人しか表示しない。本人のプロフィールが見つからない場合は送信しない。
- 初回の通知文には「動作確認」などと明記し、他の利用者へ送らない。自分宛てのテストであることを送信直前に管理者が確認する。
- OneSignal SDKの初期化・専用Service Worker登録は通知一覧ページを開いた端末で発生し得る。コードをmainへ反映すると通知一覧を開く利用者のブラウザー動作に影響する可能性があるため、反映前に差分・キャッシュ・Service Workerの影響を確認する。
- 初回確認中に他の利用者が通知一覧ページを開く可能性を考慮し、端末登録を促す案内は必要な対象者に限定して周知する。通知許可は利用者本人の明示操作がない限り要求しない。
- 自分宛ての受信が確認できるまで、管理者画面の送信先制限を解除しない。初回確認が合格した後、少人数へ段階的に広げる変更は別コミットとして行い、管理者の確認を得る。
- OneSignal APIが `accepted` を返しても端末表示の証明ではない。端末に実際に表示されたことを別途確認する。
- Apps Scriptのデプロイ・GitHub mainへのマージ・Pages公開はそれぞれ別の操作であり、一括で実行しない。各段階の結果を確認してから次へ進む。
- 無料プランの範囲を維持し、支払い方法登録や有料プランへの変更が必要と表示された場合は作業を停止する。

### 本番初回確認の停止条件

- 管理者本人のUIDと通知対象UIDが一致しない。
- 本番Apps Script URL、Script Properties、OneSignal App IDの対応関係が確認できない。
- OneSignal専用workerまたは既存PWA workerの登録状態が不明。
- Firestoreの通知状態が `sending` / `unknown` のまま残る。
- OneSignal受付結果と端末表示結果を区別できない。
- 既存の出勤・木材・学習情報のいずれかに不具合が出る。

これらの場合は再送・全体展開をせず、原因確認を優先する。

## 3. 本番環境での端末登録・初回送信（送信開始を決めた後のみ）

この章は今すぐ実行しない。送信準備が整い、管理者が開始を決めた後に行う。

- 本番OneSignalアプリを使用する。別のテストアプリは作成しない。
- まず管理者本人の端末だけで通知一覧ページを開き、端末登録UIを確認する。
- SDK初期化と通知許可要求を分離し、ページ表示時に許可ダイアログが自動表示されないことを確認する。
- 通知許可は管理者本人が「この端末で通知を有効にする」ボタンを押したときだけ要求する。
- OneSignal PushSubscriptionの `optedIn === true` を確認した後にFirebase UIDを紐づける。
- 送信開始時は `PUSH_SELF_TEST_ONLY=true` を維持し、本人UIDと送信対象UIDの一致を確認する。
- 送信停止スイッチ `PUSH_SENDING_ENABLED` を有効にする操作は、管理者が送信開始を決定した後にのみ行う。
- OneSignal APIの `accepted` と実際の端末表示を区別し、端末上で表示を確認する。
- 初回確認が完了するまで対象制限を解除しない。問題があれば送信を停止し、unknownやsending滞留の通知を再送しない。

## 4. 端末・ブラウザ確認表

| 環境 | 確認項目 | 状態 |
|---|---|---|
| Windows / Chrome | iframe POST・Firestore状態記録・端末登録・通知受信 | 未検証 |
| Windows / Edge | iframe応答・端末登録・通知受信 | 未検証 |
| Android / Chrome | PWAまたはブラウザでの通知 | 未検証 |
| iPad / Safari | ホーム画面追加を含む通知動作 | 未検証 |
| iPad / Edge PWA | 既存PWAと通知の共存 | 未検証 |

特にiPadのEdge PWAは、対応を前提にせず実機で確認する。未確認の環境について「対応済み」と案内しない。

## 5. 本番移行の判定

次のすべてを満たすまでmainへ反映しない。

- GAS POSTとFirestore状態記録の実機検証に合格。
- OneSignal workerと既存PWA workerの共存に合格。
- テスト用アカウントでUID紐づけ・ログアウト・アカウント切替に合格。
- 通知許可を拒否した端末や購読していない端末で、Firestore通知一覧が通常どおり使える。
- 失敗・タイムアウト・再試行・重複送信の挙動を確認。
- 利用者へOneSignalへの端末情報送信を説明し、組織側の承認を得る。
- 無料枠・各サービスの最新利用制限を再確認。

FrameProbeによるApps Script応答経路の診断は実施済みです。一方、現在の `shared/push-bridge.js` による実送信用フォームPOST、PushSender.gsの実行、Firestore状態更新、OneSignal SDK初期化、端末登録、実送信は未検証です。`apps-script/FrameProbe.gs` と `apps-script/frame-probe-client.html` は診断用であり、実送信には使用しません。


## 6. 公式仕様の確認先

- Google Apps Script `XFrameOptionsMode`：`ALLOWALL` はX-Frame-Optionsヘッダーを設定しない指定であり、iframe通信やCSP全体を保証するものではない。クリックジャッキング対策は実装側の責任となる。  
  https://developers.google.com/apps-script/reference/html/x-frame-options-mode
- Google Apps Script HTML Service restrictions：HTML Serviceはiframe sandboxを使用する。  
  https://developers.google.com/apps-script/guides/html/restrictions
- OneSignal Web SDK migration guide：v16のworker SDK URL、worker path / scope設定例を確認する。  
  https://github.com/OneSignal/OneSignal-Website-SDK/blob/main/MIGRATION_GUIDE.md

公式資料はAPIの使い方を示すもので、今回のGitHub Pages + Apps Script + 既存Service Workerの組み合わせで実際に動作することを保証するものではない。必ずテスト環境で確認する。


## 追加確認：OneSignal結果とFirestore保存結果を分離
- OneSignal APIが受付けた後、Firestoreへの `accepted` 状態書き込みが失敗した場合、`failed` に置き換わらず `sending` が残る可能性がある。
- この場合は送信失敗と断定せず「結果未確定」として扱い、OneSignal側の受付履歴を確認するまで同じ通知を新しいrequestIdで再送しない。
- `no_device` も同様に、OneSignalの応答を取得できたこととFirestore状態保存が完了したことを分けて確認する。


### OneSignal HTTP 200応答の判定（2026-12-18追記）

- HTTP 200でJSONにUUID形式の文字列 `id` がある場合だけ `accepted` とする。これはOneSignalの受付結果であり、端末表示の保証ではない。
- HTTP 200で `id: ""` が明示されている場合だけ `no_device` とする。OneSignalの仕様上、対象購読者が一致しなかった応答である。
- HTTP 200でもJSONが壊れている、応答が空、`id` が欠落、文字列以外、UUID形式でない場合は `unknown` とする。「受信端末なし」と誤判定しない。
- HTTP 5xxや通信例外も `unknown` とし、自動再送しない。HTTP 4xxは明示的な拒否として `failed` とする。
- テストでは、上記の正常受付・空ID・不正JSON・ID欠落・不正ID・4xx・5xxをそれぞれ確認する。実際のOneSignalに不正な応答を返させる必要はなく、テスト専用のスタブまたは単体テストで判定ロジックを確認する。

### 送信結果が不確定になるケース
- OneSignalへの要求中に通信例外、またはHTTP 5xxが返った場合、画面・Firestoreでは「結果未確定」として扱われることを確認する。
- この状態を「送信失敗」と表示して即時再送を促さないこと。
- HTTP 4xxで明示的に拒否された場合は失敗として記録されること。

## 3-A. 今回追加したSDK・端末登録UIの確認

- `shared/onesignal.js` がWeb SDK v16を読み込み、OneSignal App IDを使用して初期化する。
- workerのURLとscopeがGitHub Pagesの `/attendance-system/` サブパスを含むことを確認する。
- 通知一覧ページを開いただけではブラウザの通知許可ダイアログが表示されないこと。
- 「この端末で通知を有効にする」ボタンを本人が押したときだけ許可要求が出ること。
- 許可後にOneSignalのPushSubscriptionがoptedInとなり、Firebase UIDがexternal_idとして紐づくこと。
- 許可拒否・SDK/CDN読み込み失敗時もFirestore通知一覧が正常に表示されること。
- 別ユーザーでログインした場合、前ユーザーのUID紐づけが残らないこと。ログアウト時にOneSignal logoutが呼ばれること。
- SDK読み込み・worker登録が原因で通常ページの表示や既存root Service Workerに影響しないこと。
- iPad Edge PWAの対応は未確定。PC/Android等の確認結果と分けて記録する。


## 3-B. 通常ページへの負荷・許可要求タイミング

- ホーム、出勤、木材、学習ページではOneSignalのページSDKが読み込まれないこと。
- 通知一覧ページでSDK準備完了まで登録ボタンが無効であり、準備完了後にのみ操作できること。
- SDK準備失敗時もFirestore通知一覧を利用でき、プッシュ登録エラーがページ全体の表示を止めないこと。
- `OneSignal.init()`開始後にタイムアウトまたは失敗した場合、同じページ内で初期化を二重実行しないこと。再試行する場合はページを再読み込みしてから行う。SDKスクリプトの読み込み開始前の失敗とは分けて確認する。
- 通常ページからログアウトした場合もOneSignalの外部IDが解除されること。

- 通常ページではSDKが読み込まれず、ログアウト時には必要なOneSignal logoutが試みられること。
- 通知一覧ページの共通シェルとFirestore通知一覧がOneSignal初期化完了前に表示されること。
- 登録成功後のボタンが無効状態を維持し、連続クリックで登録処理が重複しないこと。


### 2026-12-18: 既存購読済み端末の表示

- 通知一覧ページを開いた時点ですでにOneSignalの購読が有効で、Firebase UIDとの同期に成功した場合は、登録ボタンを「通知は有効です」として無効化し、再度の許可要求を促さない。
- 未購読またはUID同期に失敗した場合は、SDK準備完了後に登録ボタンを有効化する。
- 既存購読済み端末でページを再読み込みし、ボタン表示・UID紐づけ・通知一覧の表示が正常であることをテストする。


### 2026-12-18: ブラウザー許可とOneSignal購読の分離

- OneSignal v16では、`Notifications.requestPermission()`はブラウザーの通知許可要求、`User.PushSubscription.optIn()`はPush購読の開始として別APIであることを公式移行ガイドで確認。
- 登録ボタン操作時にのみ `requestPermission()` を呼び、ブラウザー権限が `granted` になった後に `optIn()` を実行する。
- `optIn()` 完了後に `optedIn === true` を確認してからFirebase UIDを `OneSignal.login()` で紐づける。
- ブラウザー許可が拒否・未確定の場合は購読処理を進めず、UIDも紐づけない。
- 実機テストでは、許可拒否、許可済みだが未購読、許可後の新規購読、すでに購読済みの再訪問を分けて確認する。


### 2026-12-18: 通知本文の長さ制限

- 管理者画面のタイトル入力に80文字、本文入力に500文字の上限を設定し、Apps Script側の検証上限と一致させた。
- 実機確認では上限ちょうどの入力が登録でき、上限を超える入力がUIから入らないことを確認する。
- これはPush中継の拒否によってFirestore通知だけが作成されるケースを減らすための入力補助であり、Apps Script側のサーバー検証も残す。


- 管理者画面ではHTMLのmaxlengthに加え、Firestoreへ保存する前にもタイトル80文字・本文500文字を検証する。ブラウザー側の入力制限を迂回した値でも、上限超過の通知レコードを作成しないことを確認する。


## 送信停止状態の重要な確認

- Apps Scriptに `PUSH_SENDING_ENABLED=false` を設定した状態では、OneSignal APIは呼び出されない。
- `PUSH_SENDING_ENABLED` が未設定・false・その他の値の場合も送信停止となる。
- `PUSH_SENDER_URL` が空欄ならブラウザーからApps ScriptへのPOST自体が行われない。
- この二重の停止状態を維持したまま、コード・設定・デプロイ準備までを進める。
- 実際に送信を始める時点でのみ、管理者が送信スイッチと接続URLの扱いを改めて確認する。
