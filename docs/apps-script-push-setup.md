# Google Apps Script 本番送信準備手順

本書は、実際の通知送信をまだ行わずに本番構成を準備・確認するための手順です。

## 構成
- GitHub作業ブランチ：`feature/onesignal-sdk-integration`
- Firebase：`attendance-system-eb7d1`
- Apps Script：`PushSender-production`
- OneSignal Web SDK v16
- 既存PWA worker：ルートの `service-worker.js`（置き換えない）
- OneSignal専用worker：`push/onesignal/OneSignalSDKWorker.js`
- 通知結果：Firestore `notifications/{notificationId}`

## Apps Script設定（ユーザー確認済み）
Script Propertiesには次の5項目を登録する。値はGitHub・チャットに記録しない。
- `FIREBASE_API_KEY`
- `FIREBASE_PROJECT_ID`（`attendance-system-eb7d1`）
- `ONESIGNAL_APP_ID`
- `ONESIGNAL_REST_API_KEY`（秘密情報）
- `PUSH_SENDING_ENABLED`（送信準備中は文字列 `false`）

ユーザーから5項目の登録と、Webアプリのデプロイ完了報告を受けている。デプロイ設定は「次のユーザーとして実行：自分」「アクセスできるユーザー：全員」。デプロイURLはユーザーが手元に保管し、チャットへ貼らない。デプロイ管理画面の版番号・実URLの独立検証は未実施。

## 送信停止の仕組み
- `PUSH_SENDING_ENABLED` が文字列 `true` 以外ならOneSignal APIを呼ばず、Firestoreに `disabled / SENDING_DISABLED` を記録する。
- GitHub側 `admin_notifications_create.html` の `PUSH_SENDER_URL` は空欄。
- 初回送信先は画面側 `PUSH_SELF_TEST_ONLY=true` とApps Script側のUID一致検査の両方で管理者本人に限定。
- 現時点ではサイトからApps Scriptへの接続も、実送信も行わない。

## 未検証事項
1. デプロイ済みWebアプリの版が最新コードであること（ユーザーの操作順では最新コード差し替え後にデプロイ済みだが、版番号は未確認）。
2. Webアプリへの実POST到達。
3. Firebase IDトークン検証とFirestore状態更新。
4. OneSignal SDK初期化・Service Worker登録・端末購読・UID紐づけ。
5. 実機での通知受信。

## 実機検証を開始する段階
1. まずApps Scriptデプロイ管理画面で有効なデプロイと版を確認する。
2. GitHub差分と既存PWA workerの影響を再確認する。
3. 明示的な開始判断後に限り、管理者本人の端末登録と本人宛て限定テストを行う。
4. `PUSH_SENDER_URL` 接続、mainへのマージ、Pages公開、送信スイッチ有効化は別々に扱う。
5. 受信が確認できるまで本人限定を解除しない。

REST API Key、Firebase API Key、IDトークンはソース・チャット・GitHubへ記載しない。課金が必要な画面が出た場合は作業を止め、無料枠を維持する。組織アカウントの権限・年齢要件・公開権限は回避しない。
