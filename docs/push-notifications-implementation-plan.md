# プッシュ通知導入計画（準備段階）

## 目的
既存のFirestore通知一覧を維持したまま、管理者が通知を作成したときに、対象利用者の登録済み端末へWeb Pushを送る。

想定規模：利用者最大40人、通知は最大約100件/日。無料枠・実行上限は導入時点で再確認する。

## 採用候補
- OneSignal：Web Push配信と端末購読管理
- Google Apps Script：送信処理の定期実行
- Firebase Authentication / Firestore：既存ログイン、管理者判定、通知依頼キュー

## セキュリティ方針
1. OneSignal REST APIキーをGitHub PagesのHTML/JavaScriptへ絶対に置かない。
2. Google Apps ScriptのスクリプトプロパティにOneSignal APIキーを保存する。
3. Firebaseサービスアカウント秘密鍵もGitHubへ置かず、Apps Script側の安全な設定領域だけに保存する。
4. 通知依頼はFirestoreの専用コレクションに記録する。Firestore Security Rulesで、通常のFirebaseログイン済み管理者（students/{uid}.isAdmin == true）だけが依頼を作成できるようにする。
5. Apps Scriptはサービスアカウントで依頼キューを読み取り、送信結果（pending / processing / sent / failed）を記録する。
6. 送信対象は依頼データのtargetUidに限定し、OneSignal側でFirebase UIDをexternal_idとして端末と紐づける。
7. 既存notificationsコレクションとemployee_notifications.htmlの通知一覧は維持する。
8. 端末登録は利用者本人がログインした状態で行い、通知許可を明示的に求める。ログアウト時のOneSignalユーザー切替・解除動作も確認する。

## 重要な設計上の注意
- Apps ScriptのWebアプリをブラウザから直接呼び出す方式は、CORSや応答確認の問題があるため採用しない。
- Firestoreキュー + Apps Scriptの時間主導トリガー方式を採用候補とする。これならブラウザから秘密鍵やOneSignal APIキーへアクセスする必要がない。
- 送信処理の二重実行を防ぐため、Apps ScriptのLockServiceで排他制御する。
- 送信失敗・処理中断時の再送は、重複通知を避ける運用を決めてから実装する。
- 通知のFirestore保存とプッシュ配信は別々の結果として扱う。Firestore保存成功・Push失敗を画面で区別する。
- OneSignalへの端末登録情報送信について、利用者向けに外部サービス利用を明示する。

## 実装前に必要な設定
- OneSignalアプリの作成とWeb Push設定（App ID、REST API Key）
- GitHub Pagesの正確なサイトURLを許可ドメインとして設定
- Firebaseプロジェクトに専用サービスアカウントを用意し、Firestoreの必要最小限の権限のみ付与
- Apps Scriptプロジェクトを作成し、OneSignalキー・サービスアカウント情報をスクリプトプロパティへ設定
- Apps Scriptの時間主導トリガーを設定（例：1分ごと。ただし実行上限と遅延を確認）
- iPadOS/Edge PWA、Android、PCの対応範囲を実機確認

## 実装順序
1. この準備ブランチで送信ワーカーとFirestoreルール案を作成し、静的レビューする。
2. OneSignal・Apps Script・Firebase側の設定を行う。
3. 端末登録だけを限定テストし、既存ログイン・画面表示に影響しないことを確認する。
4. 管理者の通知作成画面から通知依頼キューへ登録する処理を追加する。
5. テスト用利用者・端末で送信、失敗、重複防止、ログアウト・再ログインを検証する。
6. PC・スマホ・iPadの実機確認後に本番ブランチへ反映する。

## 現在の状態
- 準備ブランチを作成済み。
- 本番ブランチ・公開サイト・Firestoreルール・通知画面にはまだ変更を加えていない。
- OneSignalアプリID/APIキー、Firebaseサービスアカウント、Apps Script URLは未設定。
- iPad Edge PWAでのWeb Push受信は未検証。
