/*!
 * pdf2text.js — a-blog cms 管理画面用
 * メディアカスタムフィールドに PDF がセットされたら、対になる textarea に抽出テキストを入れる。
 *
 *   <textarea name="doc_text" data-pdf2text-source="doc_pdf"></textarea>
 *   <input type="hidden" name="doc_text" data-pdf2text-source="doc_pdf">  （hidden / text でも可）
 *
 * 同じディレクトリに pdf.min.js（pdfjs-dist）を置くこと。worker・CMap・wasm は a-blog cms 本体の js/dest/ を使う。
 */
(function (root, factory) {
  'use strict';
  var script = typeof document !== 'undefined' ? document.currentScript : null;
  var api = factory(root, script);
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  } else {
    root.Pdf2Text = api;
    api.boot();
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function (root, script) {
  'use strict';

  var VERSION = '0.5.1';
  var ATTR = 'data-pdf2text-source';
  var EVENT = 'acms.media-field.change';

  // ---------------------------------------------------------------------------
  // 整形（DOM 非依存。Node からもテストできる）
  // ---------------------------------------------------------------------------

  // かな・漢字・全角記号・半角カナ
  var JP = '\\u3000-\\u30ff\\u3400-\\u9fff\\uf900-\\ufaff\\uff00-\\uffef';
  var RE_JP_GAP = new RegExp('([' + JP + ']) +(?=[' + JP + '])', 'g');
  var RE_TERMINATOR = /[。．！？!?」』）)】］\]]$/;
  var RE_SENTENCE_END = /[。．.！？!?]$/;
  // アイコンフォントなどの私用領域と制御文字
  var RE_NOISE = /[\u0000-\u0008\u000b-\u001f\ue000-\uf8ff\ufffd]/g;
  var RE_ASCII_WORD_END = /[A-Za-z0-9,.;:]$/;
  var RE_ASCII_WORD_START = /^[A-Za-z0-9]/;

  /** 均等割り付けで入る和文字間の空白を取り除く（1 行に 2 か所以上あるときだけ） */
  function stripJustifySpaces(text) {
    var hits = text.match(RE_JP_GAP);
    if (!hits || hits.length < 2) return text;
    return text.replace(RE_JP_GAP, '$1');
  }

  /** pdf.js の getTextContent().items を行の配列にする */
  function itemsToLines(items) {
    var lines = [];
    var cur = null;
    function flush() {
      if (cur && cur.text.trim()) {
        cur.text = stripJustifySpaces(cur.text.replace(RE_NOISE, '').replace(/\s+/g, ' ').trim());
        if (cur.text) lines.push(cur);
      }
      cur = null;
    }
    for (var i = 0; i < items.length; i++) {
      var it = items[i];
      if (typeof it.str !== 'string') continue;
      if (it.str.trim()) {
        var t = it.transform || [1, 0, 0, 1, 0, 0];
        var size = Math.sqrt(t[2] * t[2] + t[3] * t[3]) || it.height || 0;
        var left = t[4];
        var right = t[4] + (it.width || 0);
        if (!cur) {
          cur = { text: '', size: size, left: left, right: right, y: t[5] };
        } else {
          if (size > cur.size) cur.size = size;
          if (left < cur.left) cur.left = left;
          if (right > cur.right) cur.right = right;
        }
      }
      if (cur) cur.text += it.str;
      if (it.hasEOL) flush();
    }
    flush();
    return lines;
  }

  /** 前の行と次の行が同じブロック（同じ文字サイズ・左端・行送り）に属するか */
  function isSameBlock(prev, next) {
    var size = Math.max(prev.size, next.size) || 1;
    if (Math.abs(prev.size - next.size) > 0.6) return false; // 見出しと本文
    var gap = prev.y - next.y;
    if (gap <= 0 || gap > size * 1.9) return false; // 段落間・別の段
    if (Math.abs(prev.left - next.left) > size * 1.2) return false; // 字下げ 1 文字分までは許す
    return true;
  }

  /**
   * 各行に「次の行へ折り返しているか」を付ける。
   * 折り返した行はブロックの右端まで届いている。届いていない行は箇条書きや段落の最終行とみなす。
   */
  function markWrapped(lines) {
    var start = 0;
    for (var i = 1; i <= lines.length; i++) {
      if (i < lines.length && isSameBlock(lines[i - 1], lines[i])) continue;
      var right = -Infinity;
      var left = Infinity;
      for (var j = start; j < i; j++) {
        right = Math.max(right, lines[j].right);
        left = Math.min(left, lines[j].left);
      }
      var full = 0;
      for (var k = start; k < i - 1; k++) {
        var slack = Math.max(lines[k].size * 2, (right - left) * 0.12);
        lines[k].full = lines[k].right >= right - slack;
        if (lines[k].full) full++;
      }
      // 3 行以上のブロックで右端まで届く行が少数なら、段落ではなく箇条書きとみなして何もつながない
      // 2 行だけのブロックは見出しや 2 項目の箇条書きと区別できないので、次の行が文末で終わるときだけつなぐ
      var count = i - 1 - start;
      var paragraph = count >= 2 && full >= count * 0.6;
      for (var m = start; m < i - 1; m++) {
        var continues = paragraph || RE_SENTENCE_END.test(lines[m + 1].text);
        lines[m].wrapped = continues && lines[m].full && !RE_TERMINATOR.test(lines[m].text);
      }
      start = i;
    }
  }

  function joinLines(a, b) {
    return RE_ASCII_WORD_END.test(a) && RE_ASCII_WORD_START.test(b) ? a + ' ' + b : a + b;
  }

  /** ページごとの行配列（itemsToLines の結果）をプレーンテキストにする */
  function linesToText(pages) {
    var out = [];
    for (var p = 0; p < pages.length; p++) {
      var lines = pages[p];
      var blocks = [];
      var prev = null;
      markWrapped(lines);
      for (var i = 0; i < lines.length; i++) {
        var line = lines[i];
        if (prev && prev.wrapped) {
          blocks[blocks.length - 1] = joinLines(blocks[blocks.length - 1], line.text);
        } else {
          if (prev) {
            var gap = prev.y - line.y;
            var size = Math.max(prev.size, line.size) || 1;
            if (gap > size * 2.5 || gap < 0) blocks.push(''); // 大きな行間・段の折り返しは空行
          }
          blocks.push(line.text);
        }
        prev = line;
      }
      var text = blocks.join('\n').replace(/\n{3,}/g, '\n\n').trim();
      if (text) out.push(text);
    }
    return out.join('\n\n');
  }

  // ---------------------------------------------------------------------------
  // 抽出（pdf.js）
  // ---------------------------------------------------------------------------

  var pdfjsPromise = null;

  function baseUrl() {
    var src = script && script.src ? script.src : '';
    return src.replace(/[^/]*(\?.*)?$/, '');
  }

  function option(name, fallback) {
    var value = script && script.getAttribute('data-' + name);
    return value || fallback;
  }

  function acmsRoot() {
    return root.ACMS && root.ACMS.Config && root.ACMS.Config.root ? root.ACMS.Config.root : '/';
  }

  function loadPdfjs() {
    if (!pdfjsPromise) {
      var base = baseUrl();
      pdfjsPromise = import(option('pdfjs-url', base + 'pdf.min.js')).then(function (pdfjs) {
        // worker は本体同梱のものを使う。pdf.min.js と版が違うと pdf.js がエラーにする
        pdfjs.GlobalWorkerOptions.workerSrc = option('worker-url', acmsRoot() + 'js/dest/pdf.worker.js');
        return pdfjs;
      });
      pdfjsPromise.catch(function () {
        pdfjsPromise = null;
      });
    }
    return pdfjsPromise;
  }

  /**
   * PDF からテキストを抽出する。
   * @param {ArrayBuffer|Uint8Array} data
   * @param {{pdfjs?: object, cMapUrl?: string, wasmUrl?: string}} [opts]
   * @returns {Promise<{text: string, pages: number}>}
   */
  function extractText(data, opts) {
    opts = opts || {};
    var ready = opts.pdfjs ? Promise.resolve(opts.pdfjs) : loadPdfjs();
    return ready.then(function (pdfjs) {
      var task = pdfjs.getDocument({
        data: data instanceof Uint8Array ? data : new Uint8Array(data),
        cMapUrl: opts.cMapUrl || option('cmap-url', acmsRoot() + 'js/dest/cmaps/'),
        cMapPacked: true,
        wasmUrl: opts.wasmUrl || option('wasm-url', acmsRoot() + 'js/dest/wasm/'),
        verbosity: 0,
      });
      return task.promise
        .then(function (doc) {
          var pages = [];
          var chain = Promise.resolve();
          for (var n = 1; n <= doc.numPages; n++) {
            (function (num) {
              chain = chain
                .then(function () {
                  return doc.getPage(num);
                })
                .then(function (page) {
                  return page.getTextContent().then(function (content) {
                    pages.push(itemsToLines(content.items));
                    page.cleanup();
                  });
                });
            })(n);
          }
          return chain.then(function () {
            return { text: linesToText(pages), pages: doc.numPages };
          });
        })
        .then(
          function (result) {
            return task.destroy().then(function () {
              return result;
            });
          },
          function (error) {
            return task.destroy().then(function () {
              throw error;
            });
          }
        );
    });
  }

  // ---------------------------------------------------------------------------
  // a-blog cms 管理画面との接続
  // ---------------------------------------------------------------------------

  var runs = new WeakMap(); // textarea → 実行番号（古い実行の結果を捨てる）
  var counter = 0;
  var extracted = new WeakMap(); // textarea → この画面で最後に抽出して入れたテキスト

  /** フィールドグループの name="foo[]" / "foo[3]" を foo に揃える */
  function fieldName(name) {
    return String(name || '').replace(/\[[^\]]*\]$/, '');
  }

  function escapeAttr(value) {
    return String(value).replace(/["\\]/g, '\\$&');
  }

  /**
   * 対を探す範囲。フィールドグループの行（.sortable-item）の中ならその行、それ以外はフォーム全体。
   * 行の中に相手がいなければフォーム全体も見る。
   */
  function scopes(el) {
    var list = [];
    var row = el.closest('.sortable-item');
    if (row) list.push(row);
    list.push(el.form || document);
    return list;
  }

  /** メディアの hidden input に対応する抽出先（textarea / input）を探す */
  function findTextareas(input) {
    var match = '[' + ATTR + '="' + escapeAttr(fieldName(input.name)) + '"]';
    var selector = 'textarea' + match + ', input' + match;
    var list = scopes(input);
    var row = input.closest('.sortable-item');
    for (var i = 0; i < list.length; i++) {
      var found = Array.prototype.filter.call(list[i].querySelectorAll(selector), function (el) {
        // フォーム全体から探すときは、グループの行に属するもの（雛形の行を含む）を除く
        return list[i] === row || !el.closest('.sortable-item');
      });
      if (found.length) return found;
    }
    return [];
  }

  /** 抽出先に対応するメディアの hidden input を探す */
  function findInput(textarea) {
    var source = textarea.getAttribute(ATTR);
    var list = scopes(textarea);
    var row = textarea.closest('.sortable-item');
    for (var i = 0; i < list.length; i++) {
      var inputs = list[i].querySelectorAll('input[type="hidden"]');
      for (var k = 0; k < inputs.length; k++) {
        var name = inputs[k].name || '';
        if (inputs[k].hasAttribute(ATTR)) continue; // 抽出先の hidden 自身は除く
        if (list[i] !== row && inputs[k].closest('.sortable-item')) continue;
        if (name.indexOf(':') === -1 && fieldName(name) === source) return inputs[k];
      }
    }
    return null;
  }

  /** 抽出先に入っている文字数（改行を含む。絵文字などのサロゲートペアは 1 文字） */
  function countChars(value) {
    var pairs = value.match(/[\uD800-\uDBFF][\uDC00-\uDFFF]/g);
    return value.length - (pairs ? pairs.length : 0);
  }

  function countText(textarea) {
    var count = countChars(textarea.value || '');
    return count ? count + ' 文字' : '';
  }

  /** 状態を表示する。伝えることが無いとき（message が空）は、いまの文字数を出す */
  function setStatus(textarea, message, state) {
    var tools = ensureTools(textarea);
    var status = tools.querySelector('.pdf2text-status');
    status.textContent = message || (state === 'busy' ? '' : countText(textarea));
    status.setAttribute('data-state', state || '');
    var button = tools.querySelector('button');
    if (button) button.disabled = state === 'busy';
  }

  function ensureTools(textarea) {
    var next = textarea.nextElementSibling;
    if (next && next.classList.contains('pdf2text-tools')) return next;
    var tools = document.createElement('div');
    tools.className = 'pdf2text-tools';
    tools.style.cssText = 'margin-top:4px;display:flex;align-items:center;gap:8px;';
    var button = document.createElement('button');
    button.type = 'button';
    button.className = 'acms-admin-btn-admin pdf2text-button';
    button.textContent = 'テキストを抽出';
    var status = document.createElement('span');
    status.className = 'pdf2text-status';
    status.setAttribute('aria-live', 'polite');
    status.style.fontSize = '12px';
    // hidden は中身が見えず、PDF の差し替え・解除に常に追従するので、手動のボタンは出さない（状態表示だけ）
    if (!isHidden(textarea)) tools.appendChild(button);
    tools.appendChild(status);
    textarea.insertAdjacentElement('afterend', tools);
    status.textContent = countText(textarea);
    return tools;
  }

  function fetchMedia(mid) {
    var ACMS = root.ACMS;
    var url = ACMS.Library.acmsLink(
      { tpl: 'ajax/edit/media-edit.json', bid: ACMS.Config.bid, Query: { cache: String(Date.now()) } },
      false
    );
    url += (url.indexOf('?') === -1 ? '?' : '&') + '_mid=' + encodeURIComponent(mid);
    return fetch(url, { credentials: 'same-origin', headers: { 'X-Requested-With': 'XMLHttpRequest' } })
      .then(function (res) {
        if (!res.ok) throw new Error('メディア情報を取得できませんでした（HTTP ' + res.status + '）。');
        return res.json();
      })
      .then(function (json) {
        if (!json || !json.item) throw new Error('メディア情報を取得できませんでした。');
        return json.item;
      });
  }

  function fetchPdf(url) {
    return fetch(url, { credentials: 'same-origin' }).then(function (res) {
      if (!res.ok) throw new Error('PDF を取得できませんでした（HTTP ' + res.status + '）。');
      return res.arrayBuffer();
    });
  }

  /** 抽出先が画面に見えない hidden か。見えないテキストは確認せず、常に PDF に合わせる */
  function isHidden(field) {
    return field.tagName === 'INPUT' && field.type === 'hidden';
  }

  function setValue(textarea, value) {
    textarea.value = value;
    textarea.dispatchEvent(new Event('input', { bubbles: true }));
    textarea.dispatchEvent(new Event('change', { bubbles: true }));
  }

  /** メディアが解除されたとき、抽出テキストも空にする。手を入れたテキストは確認してから消す */
  function clear(textarea) {
    var current = textarea.value.trim();
    if (!current) {
      setStatus(textarea, '', '');
      return;
    }
    if (!isHidden(textarea) && current !== extracted.get(textarea)) {
      if (!root.confirm('PDF が解除されました。入力済みのテキストも消去しますか？')) {
        setStatus(textarea, 'テキストは残しました。', '');
        return;
      }
    }
    setValue(textarea, '');
    extracted.delete(textarea);
    setStatus(textarea, 'PDF が解除されたため、テキストを消去しました。', '');
  }

  /**
   * @param {HTMLInputElement} input メディアの hidden input（値はメディア ID）
   * @param {HTMLTextAreaElement} textarea
   * @param {boolean} auto メディア変更による自動実行か（true のとき PDF 以外は黙って無視し、上書き前に確認する）
   */
  function run(input, textarea, auto) {
    var mid = parseInt(input.value, 10);
    var id = ++counter;
    runs.set(textarea, id); // 実行中の抽出があれば、その結果は捨てる
    if (!mid) {
      if (auto) clear(textarea);
      else setStatus(textarea, 'PDF がセットされていません。', 'error');
      return Promise.resolve();
    }
    function stale() {
      return runs.get(textarea) !== id;
    }
    setStatus(textarea, 'PDF を確認しています…', 'busy');
    return fetchMedia(mid)
      .then(function (item) {
        if (stale()) return;
        if (String(item.media_ext || '').toLowerCase() !== 'pdf') {
          setStatus(textarea, auto ? '' : 'セットされているメディアは PDF ではありません。', auto ? '' : 'error');
          return;
        }
        if (!item.media_permalink) throw new Error('PDF の URL を取得できませんでした。');
        setStatus(textarea, 'テキストを抽出しています…', 'busy');
        return fetchPdf(item.media_permalink)
          .then(function (data) {
            return extractText(data);
          })
          .then(function (result) {
            if (stale()) return;
            if (!result.text) {
              setStatus(textarea, 'テキストを抽出できませんでした（文字が画像やアウトラインになっている PDF の可能性があります）。', 'error');
              return;
            }
            var current = textarea.value.trim();
            if (auto && !isHidden(textarea) && current && current !== result.text) {
              if (!root.confirm('入力済みのテキストを、PDF から抽出したテキストで上書きしますか？')) {
                setStatus(textarea, '上書きしませんでした。', '');
                return;
              }
            }
            setValue(textarea, result.text);
            extracted.set(textarea, result.text);
            // ページ数は PDF を読んだ直後にしか分からないので、ここでだけ添える
            setStatus(textarea, result.pages + ' ページ / ' + countText(textarea), 'done');
          });
      })
      .catch(function (error) {
        if (stale()) return;
        if (root.console) root.console.error('[pdf2text]', error);
        var message = (error && error.message) || 'テキストの抽出に失敗しました。';
        if (/does not match the Worker version/.test(message)) {
          message = 'pdf.min.js と a-blog cms 本体の pdf.js の版が合いません。pdf2text を更新してください。';
        }
        setStatus(textarea, message, 'error');
      });
  }

  function scan() {
    var list = document.querySelectorAll('textarea[' + ATTR + '], input[' + ATTR + ']');
    for (var i = 0; i < list.length; i++) ensureTools(list[i]);
  }

  var booted = false;

  function boot() {
    if (booted || typeof document === 'undefined') return;
    booted = true;
    document.addEventListener(EVENT, function (event) {
      var input = event.target;
      if (!input || !input.name) return;
      findTextareas(input).forEach(function (textarea) {
        run(input, textarea, true);
      });
    });
    // フィールドグループの行は雛形ごと複製されるので、ボタンのクリックは document で受ける
    document.addEventListener('click', function (event) {
      var button = event.target && event.target.closest ? event.target.closest('.pdf2text-button') : null;
      if (!button) return;
      var textarea = button.parentElement.previousElementSibling;
      if (!textarea || !textarea.hasAttribute(ATTR)) return;
      var input = findInput(textarea);
      if (!input) {
        setStatus(textarea, '対応するメディアフィールド「' + textarea.getAttribute(ATTR) + '」が見つかりません。', 'error');
        return;
      }
      run(input, textarea, false);
    });
    // 手で編集したら、いまの文字数に更新する（抽出中の表示はそのまま）
    document.addEventListener('input', function (event) {
      var field = event.target;
      if (!field || !field.hasAttribute || !field.hasAttribute(ATTR)) return;
      var next = field.nextElementSibling;
      if (!next || !next.classList.contains('pdf2text-tools')) return;
      if (next.querySelector('.pdf2text-status').getAttribute('data-state') === 'busy') return;
      setStatus(field, '', '');
    });
    function start() {
      scan();
      // タブ・フィールドグループ追加などで後から描画される textarea にもボタンを付ける
      var timer = null;
      new MutationObserver(function () {
        if (timer) return;
        timer = setTimeout(function () {
          timer = null;
          scan();
        }, 200);
      }).observe(document.body, { childList: true, subtree: true });
    }
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', start);
    } else {
      start();
    }
  }

  return {
    version: VERSION,
    boot: boot,
    extractText: extractText,
    itemsToLines: itemsToLines,
    linesToText: linesToText,
    stripJustifySpaces: stripJustifySpaces,
  };
});
