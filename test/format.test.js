const test = require('node:test');
const assert = require('node:assert');
const { itemsToLines, linesToText, stripJustifySpaces } = require('../dist/pdf2text.js');

// pdf.js の TextItem を作る（size pt、左端 x、ベースライン y）
function item(str, x, y, size = 8, eol = true) {
  return { str, transform: [size, 0, 0, size, x, y], width: str.length * size, height: size, hasEOL: eol };
}

test('均等割り付けの字間の空白を取り除く', () => {
  assert.strictEqual(stripJustifySpaces('年 で、実 は ま だ 最 近'), '年で、実はまだ最近');
  assert.strictEqual(stripJustifySpaces('こ れ ま で XOOPS、Movable Type'), 'これまで XOOPS、Movable Type');
});

test('和文の語間の空白が 1 か所だけなら残す', () => {
  assert.strictEqual(stripJustifySpaces('氏名 山田太郎'), '氏名 山田太郎');
});

test('折り返された行をつなぐ', () => {
  const lines = itemsToLines([
    item('サイト制作にはこれまで多くの', 10, 100),
    item('ＣＭＳを扱ってきたが、現在は', 10, 90),
    item('一筋です。', 10, 80),
  ]);
  assert.strictEqual(linesToText([lines]), 'サイト制作にはこれまで多くのＣＭＳを扱ってきたが、現在は一筋です。');
});

test('右端まで届いていない行（箇条書き）はつながない', () => {
  const lines = itemsToLines([
    item('導入するメリット', 10, 100),
    item('ビジネスパートナー制度', 10, 90),
    item('ユーザーの声', 10, 80),
    item('会社概要', 10, 70),
  ]);
  assert.strictEqual(linesToText([lines]), '導入するメリット\nビジネスパートナー制度\nユーザーの声\n会社概要');
});

test('英単語どうしの折り返しは空白でつなぐ', () => {
  const lines = itemsToLines([item('this is a long line of', 10, 100), item('text.', 10, 90)]);
  assert.strictEqual(linesToText([lines]), 'this is a long line of text.');
});

test('文末で終わる行・見出し・短い行の次の長い行はつながない', () => {
  const lines = itemsToLines([
    item('見出し', 10, 120, 16),
    item('一行目の本文はここで終わります。', 10, 100),
    item('短い項目', 10, 90),
    item('それより長い次の項目の行です', 10, 80),
  ]);
  assert.strictEqual(
    linesToText([lines]),
    '見出し\n一行目の本文はここで終わります。\n短い項目\nそれより長い次の項目の行です'
  );
});

test('大きな行間は空行、ページ間も空行で区切る', () => {
  const p1 = itemsToLines([item('前の段落。', 10, 100), item('次の段落。', 10, 60)]);
  const p2 = itemsToLines([item('2 ページ目。', 10, 100)]);
  assert.strictEqual(linesToText([p1, p2]), '前の段落。\n\n次の段落。\n\n2 ページ目。');
});

test('1 行が複数の item に分かれていても 1 行にまとめる', () => {
  const lines = itemsToLines([item('前半', 10, 100, 8, false), item('後半', 26, 100, 8, true)]);
  assert.strictEqual(lines.length, 1);
  assert.strictEqual(lines[0].text, '前半後半');
});

test('テキストの無いページだけなら空文字を返す', () => {
  assert.strictEqual(linesToText([itemsToLines([])]), '');
});
