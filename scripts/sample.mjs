// 実 PDF で抽出結果を確認する: node scripts/sample.mjs <pdf...>  → test/out/*.txt
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';

const require = createRequire(import.meta.url);
const { extractText } = require('../dist/pdf2text.js');
const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const out = path.join(root, 'test/out');
fs.mkdirSync(out, { recursive: true });

// a-blog cms 本体同梱の CMap を使う（ACMS_ROOT で場所を変えられる）
const acms = process.env.ACMS_ROOT || path.resolve(root, '../../web');

for (const file of process.argv.slice(2)) {
  const started = Date.now();
  const { text, pages } = await extractText(new Uint8Array(fs.readFileSync(file)), {
    pdfjs,
    cMapUrl: `${acms}/js/dest/cmaps/`,
    wasmUrl: `${acms}/js/dest/wasm/`,
  });
  const name = path.basename(file, '.pdf');
  fs.writeFileSync(path.join(out, `${name}.txt`), text);
  console.log(`${name}: ${pages} ページ / ${text.length} 文字 / ${Date.now() - started}ms`);
}
