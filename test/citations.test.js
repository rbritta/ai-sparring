'use strict';
const { tmpDir, write, CART } = require('./helpers');
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { findCitations, checkCitations } = require('../src/citations');

const cites = (text) => findCitations(text).citations.map((c) => `${c.file}:${c.start}-${c.end}`);

test('finds path:line, ranges, GitHub anchors and line:column forms', () => {
  assert.deepEqual(cites('See src/cart.js:3, `src/cart.js:5-7`, [cart](src/cart.js#L5-L7) and lib/x.ts:9:12.'), [
    'src/cart.js:3-3',
    'src/cart.js:5-7',
    'src/cart.js:5-7',
    'lib/x.ts:9-9',
  ]);
  assert.deepEqual(cites('an en dash range: src/a.py:10\u201312'), ['src/a.py:10-12']);
  assert.deepEqual(cites('Windows src\\cart.js:3 and C:\\repo\\a.js:4 and /srv/app/a.go:5'), ['src\\cart.js:3-3', 'C:\\repo\\a.js:4-4', '/srv/app/a.go:5-5']);
});

test('times, versions, URLs and host:port are not citations', () => {
  assert.deepEqual(cites('at 10:30, v1.2:3, node:fs, https://example.com/a.js:12, example.com:8080, api.example.io:443, localhost:3000'), []);
  assert.deepEqual(cites('ratio 3:2 and the key a:b'), []);
});

test('citations inside fenced code blocks are quotes, not claims', () => {
  const text = 'claim src/cart.js:3\n```\nError at src/other.js:99:1\n```\n~~~\nsrc/also.js:1\n~~~\nafter src/cart.js:5';
  assert.deepEqual(cites(text), ['src/cart.js:3-3', 'src/cart.js:5-5']);
  assert.deepEqual(findCitations(text).citations.map((c) => c.line), [1, 8]);
});

function workspace() {
  const ws = tmpDir();
  write(path.join(ws, 'src/cart.js'), CART);
  write(path.join(ws, 'src/crlf.js'), 'a\r\nb\r\nc\r\n');
  return ws;
}

test('ok when the file and lines exist; past-end and missing when not', () => {
  const ws = workspace();
  const r = checkCitations('src/cart.js:3 src/cart.js:10 src/cart.js:11 src/cart.js:9-12 src/nope.js:1 src/cart.js:0', [ws]);
  assert.deepEqual(r.citations.map((c) => c.status), ['ok', 'ok', 'past-end', 'past-end', 'missing', 'past-end']);
  assert.equal(r.checked, 6);
  assert.equal(r.broken.length, 4);
  assert.match(r.citations[2].detail, /has 10 lines/);
  assert.equal(checkCitations('src/crlf.js:3', [ws]).citations[0].status, 'ok', 'CRLF files count lines the same');
});

test('a code block right below a citation must be in the file near those lines', () => {
  const ws = workspace();
  const good = 'The rate:\n\nsrc/cart.js:3\n\n```js\nconst TAX_RATE = 0.15;\n```\n';
  assert.equal(checkCitations(good, [ws]).citations[0].status, 'ok');
  assert.equal(checkCitations(good, [ws]).citations[0].quoted, true);
  const bad = 'src/cart.js:3\n```js\nconst TAX_RATE = 0.2;\n```';
  const r = checkCitations(bad, [ws]);
  assert.equal(r.citations[0].status, 'quote');
  assert.equal(r.broken.length, 1);
  const range = '`src/cart.js:5-8`:\n```\nfunction total(items) {\n  ...\n  return Math.round(sum * (1 + TAX_RATE) * 100) / 100;\n}\n```';
  assert.equal(checkCitations(range, [ws]).citations[0].status, 'ok', 'an elision line and spacing do not matter');
});

test('a code block is only a quote when the citation stands alone on its line', () => {
  const ws = workspace();
  const text = 'The total in src/cart.js:5 rounds once, which I would change to:\n```js\nconst other = 1;\n```';
  assert.equal(checkCitations(text, [ws]).citations[0].status, 'ok');
  assert.equal(checkCitations(text, [ws]).citations[0].quoted, false);
});

test('relative paths resolve in the first root that has the file and never climb out of it', () => {
  const ws = workspace();
  const other = tmpDir();
  write(path.join(other, 'docs/a.md'), 'one\ntwo\n');
  assert.equal(checkCitations('docs/a.md:2', [ws, other]).citations[0].status, 'ok');
  const outside = path.relative(ws, path.join(other, 'docs/a.md')).replace(/\\/g, '/');
  assert.equal(checkCitations(`${outside}:1`, [ws]).citations[0].status, 'missing', '../ out of the workspace is not followed');
});

test('absolute paths are read only inside the workspace', () => {
  const ws = workspace();
  const elsewhere = tmpDir();
  write(path.join(elsewhere, 'secret.txt'), 'x\n');
  const inside = path.join(ws, 'src', 'cart.js').replace(/\\/g, '/');
  const outside = path.join(elsewhere, 'secret.txt').replace(/\\/g, '/');
  const r = checkCitations(`${inside}:3 and ${outside}:1`, [ws]);
  assert.deepEqual(r.citations.map((c) => c.status), ['ok', 'outside']);
  assert.equal(r.broken.length, 0, 'outside is not verified, not broken');
  assert.equal(r.unverified.length, 1);
});

test('a folder cited with a line is unreadable, not broken', () => {
  const ws = workspace();
  write(path.join(ws, 'pkg.v2/index.js'), 'x\n');
  const r = checkCitations('pkg.v2:1', [ws]);
  assert.equal(r.citations[0].status, 'unreadable');
  assert.equal(r.broken.length, 0);
});
