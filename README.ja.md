<p align="center"><img src="./icon.svg" width="76" height="76" alt="XiaozhiDive"></p>

<p align="center">
  <a href="README.md">简体中文</a> · <a href="README.en.md">English</a> · <b>日本語</b> · <a href="README.ru.md">Русский</a> · <a href="README.ko.md">한국어</a> · <a href="README.es.md">Español</a>
</p>

<h1 align="center">XiaozhiDive · DSH 向けリアルタイム音声アシスタント</h1>

<p align="center">
  小智との通話中に <a href="https://github.com/deepseek-ai/deepseek-harness">DeepSeek Harness</a> のタスクへ指示を追加し、進捗の確認や次の作業の予約ができます。
</p>

<p align="center">
  <code>@geek-old-bai/dsh-xiaozhi-dive</code> · <code>0.1.10</code> · TypeScript · <a href="LICENSE">MIT</a>
</p>

<p align="center">
  <a href="#install">インストール</a> · <a href="#usage">最初のタスク</a> · <a href="#settings">設定</a> · <a href="#privacy">プライバシー</a> · <a href="#development">開発</a>
</p>

XiaozhiDive は geek-old-bai が独自に開発したサードパーティ製プラグインで、小智 AI の通信プロトコルに対応しています。小智 AI の運営元および OpenAI とは提携しておらず、両者の公認も受けていません。

> **どこから始める？** サイドバーの「小智クライアント → DSH アシスタント」で会話を選びます。対象の会話を開いている場合は、入力欄の「小智と通話」からも始められます。通話にはどちらか一方を使ってください。

XiaozhiDive は DSH のテーマに合わせて、既存の[小智クライアント](https://github.com/geek-old-bai/dsh-xiaozhi-client)にタスク操作を追加します。デバイスの認証、OTA、ウェイクワード、音声処理はクライアントが担当します。指示を受け付けたかどうかは DSH の応答で確認できます。

<a id="install"></a>

## インストール

**XiaozhiDive 0.1.10 は Git から個別にインストールするプラグインです。** 同じ DSH プロファイルで有効にした小智クライアントを利用します。GitHub で公開しており、npm には未公開です。

### DSH デスクトップ版

「プラグイン → プラグインを追加 → サードパーティ製プラグインをインストール」を開き、次の Git URL を 1 件ずつ貼り付けます。

**1. 小智クライアント 0.6.9 をインストールし、有効にします。** すでに有効な場合はこの手順を省略できます。連携済みのデバイスを再認証する必要はありません。

```text
https://github.com/geek-old-bai/dsh-xiaozhi-client.git#11be46ee8f9f28c54c6dd0ed193672c25fc95e8c
```

**2. 同じプロファイルに XiaozhiDive をインストールし、有効にします。**

```text
https://github.com/geek-old-bai/dsh-xiaozhi-dive.git
```

DSH がビルドの許可を求めた場合は、信頼できる Git プラグインのみ許可してください。`blockExoticSubdeps` は有効のままにします。

### DSH Web のコマンドライン

次のコマンドで両方のプラグインを `web` プロファイルに一括でインストールできます。

```sh
dsh plugin --profile web add "git+https://github.com/geek-old-bai/dsh-xiaozhi-client.git#11be46ee8f9f28c54c6dd0ed193672c25fc95e8c" "git+https://github.com/geek-old-bai/dsh-xiaozhi-dive.git"
```

### ソースから XiaozhiDive をビルドする場合

先に対象のプロファイルで小智クライアントを有効にします。Node.js 24、Git、pnpm を用意し、次のコマンドを実行します。ソースコードが手元にある場合は、XiaozhiDive のルートに移動して最初の 2 行を省略してください。

```sh
git clone https://github.com/geek-old-bai/dsh-xiaozhi-dive.git
cd dsh-xiaozhi-dive
pnpm install --frozen-lockfile
pnpm run test:release
```

`pnpm install` で `prepare` が自動的に実行されます。手動で再ビルドするには `pnpm run build` を実行します。DSH のプラグインインストール画面でビルド済みプロジェクトのルートの絶対パスを指定し、インストール後もそのフォルダーを残してください。

<a id="usage"></a>

## 最初のタスク

1. 音声を使う場合、未連携のデバイスは「小智公式 → デバイス → 端末認証」で連携します。文字で試す場合は「DSH アシスタント」から始められます。
2. 既存のメインの会話を選んで「赤いリンゴを描いて」と入力し、青い上向きの矢印「DSH に送信」を押します。Ctrl / Cmd + Enter でも送信できます。作業中に修正を送るとすぐに反映を依頼でき、「次のターン」なら現在の作業が終わるまで待ちます。
3. 「DSH 連携」をオンにし、「小智と通話」を押します。ウェイクワードの待機中は「你好小智」と呼びかけ、合図を待ちます。履歴や権限の確認には「元の会話 ↗」を使います。会話を切り替えると下書きと音声連携が解除されます。

表示言語は DSH に従います。以下は組み込みのルールで認識できる中国語の音声コマンドです。一部の診断メッセージも中国語です。

| 発話例 | 動作 |
| --- | --- |
| 进度如何 | 進捗と取得可能な最新の要約を確認 |
| 发给 DSH，把苹果改成绿色 | リンゴを緑に変更するよう DSH に依頼 |
| 做完再导出 | 現在の作業が終わったら書き出すよう予約 |
| 停一下 | 読み上げを中断し、聞き取りを継続 |
| 取消任务 | DSH に実行中のタスクの中止を依頼 |

「割り込む」は読み上げを中断し、「タスク停止」は作業の中止を依頼します。字幕のツール名を展開して詳細を確認できます。送信できたかどうかは DSH の受領通知で確認してください。

<a id="settings"></a>

## 設定

「DSH の設定 → XiaozhiDive」の 4 項目は初期状態ですべてオンです。同じローカルストレージを使うウィンドウ間で同期します。

| 項目 | オフにしたとき |
| --- | --- |
| サイドバー | アイコンを隠し、開いているパネル、下書き、通話を保持します。「設定 → 小智クライアント」から再び開けます。 |
| 入力欄の通話ボタン | 待機時のボタンが消えます。通話中は終了ボタンが残ります。 |
| フローティングロボット | ロボットを隠し、バックグラウンド通話中は小さな操作ボタンを残します。 |
| クライアントのタスク報告 | 自動読み上げを停止し、読み上げ待ちの内容を消去します。連携中の進捗は引き続き質問できます。再びオンにすると次の通話から有効です。 |

XiaozhiDive はクライアント本来の設定を保持します。XiaozhiDive を無効にすると会話の連携が解除され、クライアントが引き続き有効なら元の表示に戻ります。

## デスクトップ操作と所要時間

「Open Paint」など明確な指示では、意図分類用のモデル呼び出しを省きます。別の作業は実行中のタスクの後に並び、操作とアプリの許可は DSH が管理します。ブラウザーの操作結果を受け取ってから 90 秒以内なら、同じ通話で「Scroll down」と続けられます。Windows では対象の文書を一意に特定できる場合に、1 回だけスクロールして移動を確認できます。

XiaozhiDive の設定で中央値と P95 を確認し、記録を消去できます。端末に保存するのは直近 50 件の所要時間と結果の区分だけです。実行時間には確認待ちを含み、キューの待ち時間は含みません。

<a id="privacy"></a>

## プライバシー

- 通話音声は選択した小智のサービスに送られます。連携後の文字起こしや機密情報を除いた要約は、会話で選択したモデルに送られる場合があります。クラウドモデルも対象です。送信したメッセージは DSH が保存します。
- クライアントの読み取り専用ツール `dsh_task_report` はバックグラウンドの会話も対象にできます。公式サービスでは既定で端末が要約を読み上げます。自前のサーバーでは、読み上げ用に送った要約が保存される場合があります。
- アプリの操作には DSH の権限設定が適用されます。許可したウィンドウの画像が視覚モデルに送られる場合があります。XiaozhiDive が小智に返す確認結果はテキストです。対象が変わった場合や画像で変更を確認できない場合は、DSH で結果を確認してください。
- クライアントの自動再接続が有効な場合、待機時間の経過や通信障害で切断した後、新しい報告を受け取るとマイクが再びオンになることがあります。切断したままにするには手動で通話を終了してください。

<a id="development"></a>

## 開発

同じ親フォルダーの `../dsh-xiaozhi-client` で[小智クライアント 0.6.9](https://github.com/geek-old-bai/dsh-xiaozhi-client) をビルドします。XiaozhiDive のルートに戻り、以下を実行します。

```sh
pnpm install --frozen-lockfile --ignore-scripts
pnpm run dev
pnpm test
```

`.local/development` の絶対パスは、どちらのプラグインも入っていないテスト専用プロファイルでのみ指定してください。開発版は同じ親フォルダーにあるクライアントにリンクし、両方のプラグインを自動登録します。クライアントを変更したら両方を再ビルドします。自動テストは通話、会話、画面の取得を模擬します。実機の動作は別途確認してください。

## ライセンス

MIT ライセンスは XiaozhiDive 独自のコードに適用されます。第三者の資料、ライブラリ、モデルにはそれぞれのライセンスが適用されます。

Copyright (c) 2026 geek-old-bai · [MIT](LICENSE) · [第三者の権利表記](THIRD_PARTY_NOTICES.md)

[GitHub リポジトリ](https://github.com/geek-old-bai/dsh-xiaozhi-dive)
