# pdf2text

a-blog cms の管理画面で、メディアカスタムフィールドにセットした PDF からテキストを抽出し、
対になるテキストエリア（または hidden フィールド）に入れる JavaScript ライブラリです。

- 抽出はブラウザ上で [pdf.js](https://mozilla.github.io/pdf.js/) が行います。サーバー側の準備や外部 API は不要です
- プラグインではありません。テーマにファイルを置いて `<script>` を 1 行書くだけで動きます
- 抽出結果は保存前のテキストエリアに入るので、編集者が確認・修正してから保存できます

## 動作環境

- a-blog cms Ver. 3.2 系（`acms.media-field.change` イベントを発火するバージョン）
- 本体同梱の `js/dest/pdf.worker.js`（pdf.js の worker）と `js/dest/cmaps/`（日本語フォントの解釈）を使います
- 同梱の `pdf.min.js` は本体の pdf.js と同じ版（6.5.438）である必要があります。本体のアップデートで pdf.js の版が
  変わると「版が合いません」と表示されるので、pdf2text も更新してください

## 設置

1. `dist/` の中身をテーマに置きます（例: `themes/<テーマ>/js/`）。2 つが同じディレクトリにあれば、場所は問いません

   ```
   themes/<テーマ>/js/
   ├── pdf2text.js          # 本体（約 15KB）
   └── pdf.min.js           # pdf.js（PDF がセットされたときだけ読み込む）
   ```

2. エントリーのカスタムフィールド（`admin/entry/field.html` など）に書きます

   ```html
   <!-- メディアフィールド（カスタムフィールドメーカーの出力のまま） -->
   <div class="js-media-field">
     ...
     <input type="hidden" name="doc_pdf" value="{doc_pdf}" class="js-value">
     <input type="hidden" name="field[]" value="doc_pdf">
     <input type="hidden" name="doc_pdf:extension" value="media">
   </div>

   <!-- 抽出先。data-pdf2text-source にメディアフィールドの名前を書く -->
   <textarea name="doc_text" class="acms-admin-form-width-full" rows="10"
             data-pdf2text-source="doc_pdf">{doc_text}</textarea>
   <input type="hidden" name="field[]" value="doc_text">

   <script src="/themes/<テーマ>/js/pdf2text.js?v=0.5.1" defer></script>
   ```

`?v=` はブラウザのキャッシュ対策です。ライブラリを更新したら数字を変えてください。

## 動作

| 操作 | 結果 |
|---|---|
| メディアフィールドに PDF をセット | 自動で抽出してテキストエリアに入れ、`10 ページ / 19585 文字` のように表示する |
| テキストエリアに入力済みの状態で PDF を差し替え | 上書きしてよいか確認する |
| メディアを解除 | テキストエリアも空にする（抽出後に手を入れたテキスト・保存済みのテキストは確認してから消す） |
| PDF 以外のメディアをセット | 何もしない（テキストは消さない） |
| 「テキストを抽出」ボタン | セット済みの PDF から抽出し直す（保存済みエントリー用） |
| 文字が画像・アウトラインの PDF | 抽出できない旨を表示する |
| 編集画面を開いたとき・テキストを編集したとき | ボタンの横に、いまの文字数（`19585 文字`）を表示する |

抽出先は `textarea` のほか `input` でも構いません。`type="hidden"` にすると抽出結果は画面に出ず、
確認なしで常に PDF の内容に合わせます（上書き・解除時の消去とも）。hidden のときは「テキストを抽出」ボタンを出さず、
文字数などの状態表示だけを出します。すでに PDF がセットされているエントリーで抽出し直すには、PDF を選び直してください。

```html
<input type="hidden" name="doc_text" value="{doc_text}" data-pdf2text-source="doc_pdf">
<input type="hidden" name="field[]" value="doc_text">
```

ページ数は PDF を読んだ直後にしか分からないため、抽出した直後だけ表示します。文字数は改行も 1 文字に数えます。

`type="text"` など 1 行の入力欄では、ブラウザの仕様で改行が取り除かれます。

フィールドグループの中でも使えます。同じ行にあるメディアフィールドと抽出先が対になります。
グループの外では、同じフォームの中にあればどこに置いても対になります（1 つのメディアに抽出先を複数置くこともできます）。

## 整形

プレーンテキストとして次の整形をします。

- 段落の折り返しで入る改行をつなぐ（箇条書き・見出しはつながない）
- 均等割り付けで入る和文字間の空白（`こ れ ま で`）を取り除く
- アイコンフォントなどの記号（私用領域の文字）を取り除く
- 大きな行間とページの区切りは空行にする

## 制限

- 文字が画像やアウトラインになっている PDF（スキャン、入稿用データなど）は抽出できません。OCR はしません
- 段組やチラシのような自由なレイアウトでは、読む順番が入れ替わることがあります
- PDF に埋め込まれたテキストが不正確（OCR 済み PDF の誤字など）な場合は、そのまま出ます
- 表・見出しなどの構造は保持しません（Markdown には変換しません）

## オプション

`<script>` の data 属性で場所を変えられます。通常は不要です。

| 属性 | 既定値 |
|---|---|
| `data-cmap-url` | `{ACMS.Config.root}js/dest/cmaps/` |
| `data-wasm-url` | `{ACMS.Config.root}js/dest/wasm/` |
| `data-pdfjs-url` | `pdf2text.js` と同じ場所の `pdf.min.js` |
| `data-worker-url` | `{ACMS.Config.root}js/dest/pdf.worker.js` |

JavaScript から直接使うこともできます。

```js
const { text, pages } = await Pdf2Text.extractText(arrayBuffer);
```

## 開発

ビルドは不要です。`dist/pdf2text.js` がそのままソースです。

```bash
npm install
npm run vendor   # pdfjs-dist のビルド済みファイルを dist/ にコピー
npm test         # 整形処理の単体テスト
node scripts/sample.mjs path/to/file.pdf   # 実 PDF の抽出結果を test/out/ に出力
```

`test/harness/index.html` は管理画面を模した確認用ページです。ワークスペース直下をルートにした
HTTP サーバーで開きます。

同梱の pdf.js は ES モジュールですが、拡張子は `.js` にしています（`.mjs` を JavaScript として
配信しないサーバーがあるため）。

pdf.js は a-blog cms 本体と同じ `pdfjs-dist` 6.5.438（legacy ビルド）に固定しています。

## ライセンス

pdf2text は MIT License です（`LICENSE`）。

同梱している pdf.js（`dist/pdf.min.js`）は Apache License 2.0 です（`dist/LICENSE.pdfjs`）。
