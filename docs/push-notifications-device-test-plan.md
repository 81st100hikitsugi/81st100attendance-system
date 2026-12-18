# プッシュ通知・実機検証チェックリスト

## 現在の状態（2026-12-18）
- 本番用Apps Script `PushSender-production` に最新コードを差し替えたとのユーザー確認あり。
- Script Properties 5項目を登録済み。送信停止スイッチは `PUSH_SENDING_ENABLED=false`。
- Apps Script Webアプリのデプロイ完了とのユーザー報告あり。実際のデプロイ版番号とURL到達性は未検証。
- GitHub側 `PUSH_SENDER_URL=""`。main・本番Pagesは未変更。
- 実POST、Firestore状態更新、OneSignal登録、端末受信、実送信は未検証。
- 今は通知を送らない。送信停止スイッチをtrueにしない。

## A. 送信しない段階で確認できる項目
- [x] 最新コードをApps Scriptの `コード.gs` に差し替え（ユーザー報告）
- [x] Script Properties 5項目を登録（ユーザー報告）
- [x] `PUSH_SENDING_ENABLED=false`（ユーザー報告）
- [x] Webアプリをデプロイ（ユーザー報告）
- [x] Apps Scriptのデプロイ管理画面で有効なデプロイを確認（ユーザー報告。版番号の独立確認は未実施）
- [ ] GitHub Actionsの最新feature HEADに対する結果を確認
- [ ] OneSignalのWeb Push設定とGitHub PagesのサイトURLを管理画面で確認（設定変更は必要時のみ）
- [x] Apps Script WebアプリURLをfeatureブランチの通知画面に設定（ユーザー操作をGitHub上で確認。URLは文書に保存しない）

## B. 実機検証を開始するとき（開始判断前には実施しない）
1. featureブランチの最新差分と既存PWA Service Workerへの影響を確認する。
2. 管理者本人の端末で通知一覧ページを開き、SDK初期化と専用worker登録を確認する。
3. 本人が明示的にボタンを押した場合だけ通知許可を求める。
4. PushSubscriptionがoptedInであること、Firebase UIDがOneSignal external_idに紐づくことを確認する。
5. Apps Script POST到達、Firebase IDトークン検証、Firestore状態更新を確認する。
6. 実送信を開始すると決めた場合だけ、別途明示承認を得て送信停止スイッチを有効にする。初回の送信先は管理者本人のみ。
7. OneSignalの `accepted` と端末への実表示を区別して記録する。

## C. 端末別検証
| 環境 | SDK/worker | 購読 | 実際の受信 |
|---|---|---|---|
| Windows / Chrome | 未検証 | 未検証 | 未検証 |
| Windows / Edge | 未検証 | 未検証 | 未検証 |
| Android / Chrome | 未検証 | 未検証 | 未検証 |
| iPad / Safari | 未検証 | 未検証 | 未検証 |
| iPad / Edge PWA | 未検証 | 未検証 | 未検証 |

## D. 停止・再送ルール
- `queued` のままならPOST未到達・認証前失敗・Firestore更新失敗などを調べる。成功扱いしない。
- `sending` / `unknown` は結果未確定として扱い、確認前に再送しない。
- 同じ論理通知の再試行では同じrequestIdを使う。タイムアウトだけを理由に新しいIDで再送しない。
- `accepted` はOneSignalの受付であり、端末表示の証明ではない。
- 既存PWAの出勤・木材・学習情報に不具合が出たら、通知検証を停止する。

## E. 本番反映の条件
実機検証、端末登録、ログアウト・アカウント切替、購読拒否時の既存通知一覧、Service Worker共存を確認するまでmainへ反映しない。mainへのマージ、Pages公開、Apps Script再デプロイ、サイトURL接続、送信スイッチ有効化は別々の操作とし、各段階で明示確認を取る。
