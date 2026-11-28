// pdfjs-dist のビルド済みファイルを dist/ にコピーする。
// a-blog cms 本体と同じ legacy ビルドを使う（本体同梱の CMap / wasm と版を揃えるため）。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const from = path.join(root, 'node_modules/pdfjs-dist/legacy/build');
const to = path.join(root, 'dist');

// 拡張子は .js にする。.mjs を application/octet-stream で返すサーバーがあり、
// その場合ブラウザは ES モジュールとして読み込めない。
for (const source of ['pdf.min.mjs', 'pdf.worker.min.mjs']) {
  const file = source.replace(/\.mjs$/, '.js');
  fs.copyFileSync(path.join(from, source), path.join(to, file));
  console.log(`dist/${file}  ${(fs.statSync(path.join(to, file)).size / 1024).toFixed(0)} KB`);
}
fs.copyFileSync(path.join(root, 'node_modules/pdfjs-dist/LICENSE'), path.join(to, 'LICENSE.pdfjs'));
