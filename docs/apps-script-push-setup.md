# Google Apps Script 本番送信準備手順

この手順は、本番OneSignalアプリと本番Apps Scriptプロジェクト `PushSender-production` を使い、**実際の通知送信はまだ行わず、送信可能な状態まで準備する**ためのものです。

## 現在の構成

- GitHub Pages本番サイト：`https://81st100hikitsugi.github.io/81st100attendance-system/`
- GitHub準備ブランチ：`feature/onesignal-sdk-integration`
- Apps Scriptプロジェクト：`PushSender-production`
- OneSignal Web SDK：v16
- 既存のroot PWA worker：`service-worker.js`（置き換えない）
- OneSignal専用worker：`push/onesignal/OneSignalSDKWorker.js`
- 通知結果：Firestore `notifications/{notificationId}` の `pushStatus` 等を監視
- 初回送信対象：管理者本人だけ（画面の `PUSH_SELF_TEST_ONLY=true` に加え、Apps Script側でも `targetUid === adminUid` を強制）
- 課金：無料枠のみ

## Apps Scriptのスクリプトプロパティ

Apps Scriptの「プロジェクトの設定」→「スクリプト プロパティ」に、次の5項目を設定します。

| 名前 | 値 |
|---|---|
| `FIREBASE_API_KEY` | Firebase Web API Key |
| `FIREBASE_PROJECT_ID` | `attendance-system-eb7d1` |
| `ONESIGNAL_APP_ID` | 本番OneSignal App ID |
| `ONESIGNAL_REST_API_KEY` | 本番OneSignal REST API Key（秘密情報） |
| `PUSH_SENDING_ENABLED` | **`false`**（必須の送信停止スイッチ） |

4つの既存プロパティは設定済みと報告されています。新しいコードには5つ目の `PUSH_SENDING_ENABLED` が必要です。送信準備中は必ず文字列 `false` にしてください。プロパティが未設定の場合も送信は fail-closed で停止します。

REST API KeyはApps ScriptのScript Propertiesにだけ保存します。GitHub、HTML、チャット、画面共有へ貼り付けないでください。Firebaseサービスアカウント秘密鍵は使いません。

## 送信停止スイッチ

`apps-script/PushSender.gs` は、認証・管理者権限・対象プロフィール・Firestore通知内容の照合後、OneSignal APIを呼ぶ直前に `PUSH_SENDING_ENABLED` を確認します。

- 値が文字列 `true` 以外なら、OneSignal APIは呼ばず、通知状態を `disabled / SENDING_DISABLED` にします。
- 値が文字列 `true` の場合に限り、OneSignalへの送信処理へ進みます。
- さらにApps Script側で `targetUid` と認証済み管理者UIDの一致を強制します。ブラウザー側の表示制限だけではありません。
- 送信準備中は `false` のままにします。今すぐ送信しないという今回の希望に対応するため、ここは変更しません。

管理者画面は `disabled` を「プッシュ送信停止中」と表示します。Firestore通知一覧への登録と、プッシュ配信は別の処理です。

## Apps Scriptのデプロイ設定（後で行う）

コードと5つのScript Propertiesを確認した後、Apps Scriptの「デプロイ」→「新しいデプロイ」→「ウェブアプリ」で設定します。

- 次のユーザーとして実行：自分（スクリプト所有者）
- アクセスできるユーザー：全員
- デプロイ後に表示される `/exec` URLを控える。URL自体は秘密鍵ではないが、公開先を不用意に共有しない。
- FrameProbe診断用プロジェクトをデプロイ先に使わない。必ず `PushSender-production` を使う。
- 実際の送信は `PUSH_SENDING_ENABLED=false` のため実行されない。さらにGitHub側の `PUSH_SENDER_URL` も空欄のままなら、サイトからApps Scriptへ送信要求自体が送られない。

組織のアカウント管理・年齢要件・公開権限が関係する場合は、権限を持つ組織管理者が操作してください。年齢制限や組織ポリシーを回避しないでください。

## GitHub側の接続値

`admin_notifications_create.html` 内の `PUSH_SENDER_URL` は現在空欄です。準備中は空欄のまま維持します。

送信を開始する段階になったら、Apps Scriptの `/exec` URLを設定する変更を別途レビューします。URL設定だけでは送信されませんが、送信停止スイッチも必ず確認します。

## 本番での段階的な開始手順（後日）

1. OneSignalのWeb PushサイトURLが `https://81st100hikitsugi.github.io` に設定されていることを確認する。
2. Apps Scriptに最新の `PushSender.gs` を配置し、5つのScript Propertiesを確認する。特に `PUSH_SENDING_ENABLED=false`。コードを更新した場合は、Webアプリのデプロイ管理から新しいバージョンを反映する。
3. Apps Scriptをウェブアプリとしてデプロイし、`/exec` URLを控える。
4. GitHub側の変更をmainへ反映する前に、差分と既存PWA worker v92の影響を最終確認する。
5. 公開後、管理者本人の端末だけでOneSignalの端末登録を行う。通知許可は本人がボタンを押したときだけ要求する。
6. 送信開始を決めた段階で、本人限定のまま `PUSH_SENDER_URL` を接続し、送信停止スイッチの切替を管理者が明示的に行う。
7. 管理者本人宛ての動作確認が終わるまで、対象制限を解除しない。

この文書の手順を読んだだけでデプロイや送信が実行されることはありません。

## 送信状態の意味

| 状態 | 意味 |
|---|---|
| `queued` | Firestore通知を登録し、送信要求を待っている |
| `sending` | Apps ScriptがOneSignalへ送信処理中 |
| `accepted` | OneSignalが送信要求を受け付けた。端末表示の証明ではない |
| `no_device` | OneSignalが購読端末なしを明示した |
| `disabled` | 送信停止スイッチが無効。OneSignal APIは呼ばれていない |
| `failed` | 明示的な失敗 |
| `unknown` | 送信結果を確定できない。自動再送しない |
| `not_configured` | GitHub側のApps Script URLが未設定 |

## 重要な安全事項

- IDトークン、OneSignal REST API Key、個人情報をログに出さない。
- タイムアウトや `unknown` を理由に新しいrequestIdで再送しない。
- `accepted` と実際の端末表示を区別する。
- OneSignal専用workerを既存のroot workerに混ぜない。
- 有料プラン・支払い方法が必要と表示された場合は作業を止め、無料枠を維持する。
- GitHub mainへのマージ、Pages公開、Apps Scriptデプロイ、送信停止スイッチの有効化はそれぞれ独立した操作とする。
