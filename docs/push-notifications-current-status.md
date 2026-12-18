# プッシュ通知導入・現在の状態（2026-12-18）

この文書が現在状態の基準。古いセットアップ手順・テスト計画に残る「未デプロイ」等の記述より優先する。

## 環境
- リポジトリ：`81st100hikitsugi/81st100attendance-system`
- 作業ブランチ：`feature/onesignal-sdk-integration`
- Firebase：`attendance-system-eb7d1`
- Apps Script：`PushSender-production`
- 本番OneSignalアプリ／本番GitHub Pagesを利用する計画
- 本番サイト：`https://81st100hikitsugi.github.io/81st100attendance-system/`

## ユーザー確認済みの準備
- 最新の `apps-script/PushSender.gs` を `PushSender-production` の `コード.gs` に差し替えた。
- Script Propertiesを再登録し、次の5つの名前が存在することを確認した。値は保存・共有しない。
  - `FIREBASE_API_KEY`
  - `FIREBASE_PROJECT_ID`
  - `ONESIGNAL_APP_ID`
  - `ONESIGNAL_REST_API_KEY`
  - `PUSH_SENDING_ENABLED`
- `PUSH_SENDING_ENABLED` は文字列 `false`。
- Apps Script Webアプリのデプロイ完了との報告あり。設定は「次のユーザーとして実行：自分」「アクセスできるユーザー：全員」。
- デプロイURLはユーザーが手元に保管。URL・秘密値はGitHubやチャットに記録しない。
- デプロイ操作は最新コード差し替えと5プロパティ登録の後に行われたとのユーザー報告。ただしデプロイ管理画面の版番号・URLへの実アクセスは独立確認していない。

## 送信を止める安全装置（維持必須）
1. GitHub側 feature ブランチの `admin_notifications_create.html` に Apps Script WebアプリURLを設定済み（URL自体は記録しない）。
2. Apps Script側 `PUSH_SENDING_ENABLED=false`。
3. 画面側 `PUSH_SELF_TEST_ONLY=true`。
4. Apps Script側でも認証済み管理者UIDとtargetUidの一致を強制。

停止スイッチが文字列 `true` 以外ならOneSignal APIを呼ばず、Firestoreへ `disabled / SENDING_DISABLED` を記録して終了する。現在はサイト側URLが設定済みだが、featureブランチ上の変更でありPages未公開。さらに `PUSH_SENDING_ENABLED=false` のためOneSignal送信は停止中。

## GitHub状態（今回再確認）
- `main` は変更していない。
- `feature/onesignal-sdk-integration` は今回の比較で `main` より135コミット先行、遅れ0。
- 比較上の変更ファイルは16。
- 今回、featureブランチ内でサイトURLを設定した。mainへのマージ、Pages公開、通知送信は行っていない。
- 当該feature HEADに紐づくActions実行は別途確認が必要。過去の静的構文確認は、実ブラウザー・Apps Script・端末テストの代わりにはならない。

## 未検証
- デプロイ済みWebアプリの実URLへのアクセスとPOST到達。
- Firebase IDトークン検証、Firestore通知ドキュメントの読み取り・状態更新。
- OneSignal SDKの実ブラウザー初期化、専用Service Worker登録、端末購読、Firebase UID紐づけ。
- Windows/Chrome、Windows/Edge、Android、iPad等での実機通知受信。
- 通知の実表示。

## 次の作業順
1. Apps Scriptのデプロイ管理画面で、デプロイが有効であることと実行版をユーザー側で確認（URLは共有不要）。
2. 実機検証を開始する段階で、まずGitHub差分と既存PWA Service Workerへの影響を再確認する。
3. ユーザーの明示的な開始判断後に限り、本人端末のOneSignal登録と本人宛ての限定テストを準備する。通知送信スイッチはその段階までfalseのまま。
4. Apps Script URLの接続、mainへのマージ、Pages公開、送信スイッチ有効化は別々の操作として、各段階で明示確認を取る。
5. 本人宛ての受信確認が完了するまで送信対象制限を解除しない。

## 禁止事項
- 明示的な送信開始指示なしに `PUSH_SENDING_ENABLED` を `true` にしない。
- `PUSH_SENDER_URL` をmainへ反映・本番公開しない。
- mainへのマージやGitHub Pages公開を明示承認なしに行わない。
- REST API Key、Firebase API Key、Firebase IDトークンをチャットやGitHubへ記載しない。
- OneSignalの受付結果 `accepted` を、端末表示確認済みと扱わない。
