# プッシュ通知導入・現在の状態（2026-12-18）

この文書は、これまでの実装計画・セットアップ手順に対する最新の作業状態を記録する。ここに記載する状態を、古い「未デプロイ」等の記述より優先する。

## 現在の環境

- リポジトリ：`81st100hikitsugi/81st100attendance-system`
- 作業ブランチ：`feature/onesignal-sdk-integration`
- Firebaseプロジェクト：`attendance-system-eb7d1`
- Apps Scriptプロジェクト：`PushSender-production`
- OneSignal：本番Web Pushアプリ
- GitHub Pages本番サイト：`https://81st100hikitsugi.github.io/81st100attendance-system/`

## 2026-12-18に完了した準備

- 最新の `apps-script/PushSender.gs` を `PushSender-production` の `コード.gs` に反映したとユーザーが確認。
- Script Propertiesを再登録し、次の5つの名前が一覧にあることをユーザーが確認。値はこの文書・GitHubへ記録しない。
  - `FIREBASE_API_KEY`
  - `FIREBASE_PROJECT_ID`
  - `ONESIGNAL_APP_ID`
  - `ONESIGNAL_REST_API_KEY`
  - `PUSH_SENDING_ENABLED`
- `PUSH_SENDING_ENABLED` は文字列 `false`。
- Apps ScriptのWebアプリとしてデプロイ完了とのユーザー報告あり。設定は「次のユーザーとして実行：自分（所有者）」「アクセスできるユーザー：全員」。
- Googleの未確認アプリに関する承認画面を経て、デプロイが完了したとの報告あり。
- デプロイURLはユーザーが手元に保管。秘密情報ではないが、GitHub・チャットには記録しない。

## 送信を止めている安全装置（維持必須）

1. GitHub側 `admin_notifications_create.html` の `PUSH_SENDER_URL` は空欄。
2. Apps Script側 `PUSH_SENDING_ENABLED=false`。
3. 管理者画面の `PUSH_SELF_TEST_ONLY=true` を維持し、Apps Script側でも `targetUid === adminUid` を強制する。初回確認対象はログイン中の管理者本人だけ。

Apps Scriptのコードは、停止スイッチが文字列 `true` 以外ならOneSignal APIを呼び出さず、Firestoreへ `disabled / SENDING_DISABLED` を記録して終了する。したがって、Webアプリをデプロイしただけでは通知は送信されない。

## GitHubの状態

- `main` は変更していない。
- `feature/onesignal-sdk-integration` は `main` より先行しており、main側の未取り込み変更はない。
- 直近比較では通知関連16ファイルが変更対象。
- この準備ではmainへのマージ、GitHub Pages公開、サイト側URL接続、通知送信を行っていない。
- 2026-12-18時点でGitHub Actionsの当該コミットに紐づくpush workflow runは確認されていない。静的構文確認は以前に実施済みだが、ブラウザー・Apps Script実行・端末テストを意味しない。

## 未確認事項

- デプロイ済みWebアプリのURLが正しく控えられていること（URL文字列自体はこの文書に保存しない）。
- デプロイされたWebアプリの実行版が、今回差し替えた最新コードであること。今回、Apps Script側にも本人宛て限定チェックを追加したため、実際の接続前に最新コードを `コード.gs` へ反映し、新しいデプロイバージョンを作る必要がある。ユーザー操作の順序上は最新コード差し替え後にデプロイしたとの報告だが、Apps Script管理画面の版情報までは独立確認できていない。
- Apps Scriptへの実POST、Firebase IDトークン検証、Firestore状態更新。
- OneSignal SDKの実ブラウザー初期化、専用Service Worker登録、端末購読、Firebase UID紐づけ。
- iPad Edge PWAを含む各端末での通知受信。
- 実際の通知表示。

## 次の段階（送信しない準備）

1. デプロイURLをユーザー側で保管し、チャットやGitHubへ貼らない。
2. 実機確認の開始を決めるまでは、サイト側 `PUSH_SENDER_URL` を空欄、Apps Script側 `PUSH_SENDING_ENABLED=false` のまま維持する。
3. 実機確認を始める際は、まずGitHub差分・既存PWA Service Workerへの影響を再確認し、ユーザーの明示的な承認を得てから、必要な変更をfeatureブランチに限定して行う。
4. サイト側の接続、mainへのマージ、Pages公開、Apps Scriptの再デプロイ、送信スイッチ有効化は別々の操作とする。一括実行しない。
5. 初回の実送信を行う場合も、ユーザーが明示的に開始を決めた後に限り、管理者本人のUIDだけを対象にする。受信確認が終わるまで対象制限を解除しない。

## 禁止事項

- `PUSH_SENDING_ENABLED` をユーザーの明示的な開始指示なしに `true` にしない。
- `PUSH_SENDER_URL` をmainへ反映・本番公開しない。
- mainへのマージやGitHub Pages公開を、ユーザーの明示的な承認なしに行わない。
- OneSignal REST API Key、Firebase API Key、Firebase IDトークンをチャットやGitHubへ記載しない。
- 実際に届いたことを確認する前に「通知送信成功」と断定しない。
