# プッシュ通知・実機検証チェックリスト（準備用）

この文書は、OneSignal App ID・Apps Script URLが未設定の段階で、次回の検証を安全に進めるための手順です。ここに書かれた確認を終えるまで、実利用者への配信や本番接続は行いません。

## 0. 検証の境界

- 対象は `feature/push-notifications-preparation` ブランチのみ。main / 公開サイトは変更しない。
- 最初のGAS検証は、Firebase認証・Firestore・OneSignalを呼ばない「応答確認専用」の最小Webアプリで行う。
- Firebase IDトークン、OneSignal REST APIキー、実利用者UID、個人情報をテストHTML・URL・ログ・チャットへ貼り付けない。
- OneSignalの実送信は、iframe通信とService Workerの検証が終わるまで行わない。
- iframeがブラウザに拒否された場合、セキュリティヘッダーを回避しようとせず、この方式を中止して別方式を再設計する。

## 1. Apps Script iframe通信の確認

### 1-A. 最小応答テスト

1. テスト専用Apps Scriptプロジェクトを作る。既存の送信者コードやOneSignal APIキーは設定しない。
2. リポジトリの `apps-script/FrameProbe.gs` だけを貼り付ける。この診断コードは認証情報を受け取らず、外部APIも呼び出さない。`*` 宛てpostMessageは固定テストnonceしか含まない診断専用であり、本番送信コードへ転用しない。
3. Webアプリとしてテスト用にデプロイし、`apps-script/frame-probe-client.html` をブラウザで開いてテストURLを入力する。このHTMLはローカルファイルとして開いてもよく、診断専用で認証情報を入力しない。`nonce` にはランダムな16文字以上の英数字・`_`・`-`、`destination` には `parent` または `top` を指定し、両方を別々に試す。
4. Chrome / Edgeの開発者ツールで、iframeが読み込めるか、CSP / X-Frame-Optionsによる拒否がないかを確認する。
5. 親ページがmessageイベントを受信するか確認し、次の情報を記録する（値そのものは共有しない）。
   - `event.origin` がどのoriginか
   - `event.source === iframe.contentWindow` がtrueかfalseか
   - メッセージのnonceが送信時のnonceと一致するか
   - iframe内部のラッパーを経由したときに、親ページまでメッセージが届くか
   - 応答HTMLから `parent.postMessage` で送った場合と `top.postMessage` で送った場合の到達先の違い
   - `window.parent` / `window.top` のフレーム階層（値やURLではなく階層数・関係だけ）

### 1-B. 合格条件

- iframeがブロックされず読み込まれる。
- 最上位の親ページで応答を受信できる。
- `parent` / `top` のどちらを使うか、実測結果に基づいて決定できる。
- 応答の送信元originを、実測したGoogle側originに限定して検証できる。
- リクエストごとのnonceを照合できる。
- 応答がない場合はタイムアウトし、Firestore通知保存結果とPush結果を混同しない。
- ChromeとEdgeの両方で同じ結果になる。

`event.source` が外側iframeと一致しない場合、source検証を単純に外すだけで済ませない。Apps Script HTML Serviceはiframe sandboxで動作するため、外側のWebアプリiframeとHTML本文の実行フレームが別になる可能性を確認する。`parent.postMessage` が中間フレームに届くのか、`top.postMessage` が最上位ページに届くのかをテスト専用応答で比較する。実際のフレーム階層・originを確認し、nonceと送信元originを含む安全な検証方式を再設計する。GASの内部フレーム構造を推測で決め打ちしない。

### 1-C. 不合格時

- iframe拒否、CSP拒否、メッセージ未達、originを安全に判定できない、のいずれかがあれば現行bridgeは採用しない。
- `shared/push-bridge.js` を本番接続しない。
- CORSを無効化したり、認証情報をURLクエリへ移したり、JSONPで代替したりしない。
- 別の中継方式を選ぶ場合は、認証・管理者権限・秘密鍵の保管・無料枠を改めて設計する。

## 2. 既存Service Workerの確認

OneSignalをまだ初期化せず、現在のPWAが登録しているworkerの状態だけを確認する。

- 登録スクリプトが `service-worker.js` であること。
- scopeがGitHub Pagesのプロジェクトサブパスに収まっていること。
- 同じscopeに複数のworker登録ができていないこと。
- 画面遷移、オフライン時のキャッシュ表示、更新後の新worker有効化に既存の不具合がないこと。
- 検証前に本番のworkerへOneSignalの `importScripts` を追加しない。

OneSignal統合のテスト時は、既存workerのキャッシュ処理・install・activate・fetchを維持したまま、pushイベント処理が共存できるかを確認する。別の同一scope workerを追加しない。

## 3. OneSignalの端末登録・受信テスト（前段階合格後のみ）

- テスト専用OneSignalアプリとテスト用アカウント・端末だけを使用する。
- SDK初期化と通知許可要求を分離し、ページ表示時に許可ダイアログを自動表示しない。
- 利用者が明示的に操作したときだけ通知許可を要求する。
- Firebase UIDの紐づけ・ログアウト時の解除・別アカウントへの切替を確認する。
- 同じ論理通知の再試行では同じUUID v4のrequestIdを再利用する。
- Firestore保存成功とPush送信成功/失敗を別々に表示する。
- 端末に通知が届くことと、OneSignal APIが受付けたことを同一視しない。

## 4. 端末・ブラウザ確認表

| 環境 | 確認項目 | 状態 |
|---|---|---|
| Windows / Chrome | iframe応答・端末登録・通知受信 | 未検証 |
| Windows / Edge | iframe応答・端末登録・通知受信 | 未検証 |
| Android / Chrome | PWAまたはブラウザでの通知 | 未検証 |
| iPad / Safari | ホーム画面追加を含む通知動作 | 未検証 |
| iPad / Edge PWA | 既存PWAと通知の共存 | 未検証 |

特にiPadのEdge PWAは、対応を前提にせず実機で確認する。未確認の環境について「対応済み」と案内しない。

## 5. 本番移行の判定

次のすべてを満たすまでmainへ反映しない。

- GAS通信の実機検証に合格。
- OneSignal workerと既存PWA workerの共存に合格。
- テスト用アカウントでUID紐づけ・ログアウト・アカウント切替に合格。
- 通知許可を拒否した端末や購読していない端末で、Firestore通知一覧が通常どおり使える。
- 失敗・タイムアウト・再試行・重複送信の挙動を確認。
- 利用者へOneSignalへの端末情報送信を説明し、組織側の承認を得る。
- 無料枠・各サービスの最新利用制限を再確認。

現時点では、通信ブリッジ、OneSignal SDK初期化、端末登録、実送信はいずれも未検証です。`apps-script/FrameProbe.gs` と `apps-script/frame-probe-client.html` は通信経路を調べるためだけの診断用ファイルであり、実送信には使用しません。


## 6. 公式仕様の確認先

- Google Apps Script `XFrameOptionsMode`：`ALLOWALL` はX-Frame-Optionsヘッダーを設定しない指定であり、iframe通信やCSP全体を保証するものではない。クリックジャッキング対策は実装側の責任となる。  
  https://developers.google.com/apps-script/reference/html/x-frame-options-mode
- Google Apps Script HTML Service restrictions：HTML Serviceはiframe sandboxを使用する。  
  https://developers.google.com/apps-script/guides/html/restrictions
- OneSignal Web SDK migration guide：v16のworker SDK URL、worker path / scope設定例を確認する。  
  https://github.com/OneSignal/OneSignal-Website-SDK/blob/main/MIGRATION_GUIDE.md

公式資料はAPIの使い方を示すもので、今回のGitHub Pages + Apps Script + 既存Service Workerの組み合わせで実際に動作することを保証するものではない。必ずテスト環境で確認する。
