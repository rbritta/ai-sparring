'use strict';
const { tmpDir, write, CART } = require('./helpers');
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { findCitations, checkCitations, locate } = require('../src/citations');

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

test('a citation in the text of a link is read against the link target', () => {
  const ws = workspace();
  const r = checkCitations('The rate is set in [cart.js:3](src/cart.js#L3), and the total in [cart.js:5](src/cart.js).', [ws]);
  assert.deepEqual(r.citations.map((c) => [c.file, c.start, c.status]), [['src/cart.js', 3, 'ok'], ['src/cart.js', 5, 'ok']]);
  assert.equal(r.broken.length, 0);
  assert.deepEqual(cites('[a.js:3](https://example.com/repo/a.js)'), ['a.js:3-3'], 'a web link names no workspace file');
});

test('citations inside a code block indented in a list are quotes too', () => {
  assert.deepEqual(cites('1. The trace:\n\n   ```\n   at src/legacy/old.js:412:9\n   ```\n2. src/cart.js:3'), ['src/cart.js:3-3']);
});

test('a quote is the cited lines in order: a line left out needs an elision line', () => {
  const ws = workspace();
  const skipped = 'src/cart.js:5-8\n```js\nfunction total(items) {\n  return Math.round(sum * (1 + TAX_RATE) * 100) / 100;\n}\n```';
  assert.equal(checkCitations(skipped, [ws]).citations[0].status, 'quote', 'the line that computes sum is left out without a mark');
  const elided = 'src/cart.js:5-8\n```js\nfunction total(items) {\n  // ...\n  return Math.round(sum * (1 + TAX_RATE) * 100) / 100;\n}\n```';
  assert.equal(checkCitations(elided, [ws]).citations[0].status, 'ok');
});

test('a quote may be part of a line, but not a cut word or number', () => {
  const ws = workspace();
  const cut = 'src/cart.js:3\n```js\nconst TAX_RATE = 0.1\n```';
  assert.equal(checkCitations(cut, [ws]).citations[0].status, 'quote', '0.1 is not 0.15');
  const part = 'src/cart.js:7\n```js\nMath.round(sum * (1 + TAX_RATE) * 100)\n```';
  assert.equal(checkCitations(part, [ws]).citations[0].status, 'ok');
});

test('a range that runs backwards and line 0 say what is wrong', () => {
  const ws = workspace();
  const r = checkCitations('src/cart.js:7-5 and src/cart.js:0', [ws]);
  assert.deepEqual(r.citations.map((c) => c.status), ['past-end', 'past-end']);
  assert.match(r.citations[0].detail, /ends before it starts/);
  assert.match(r.citations[1].detail, /counted from 1/);
});

test('a link inside the workspace that leads out of it is not read', () => {
  const ws = workspace();
  const elsewhere = tmpDir();
  write(path.join(elsewhere, 'secret.env'), 'TOKEN=abc\nOTHER=1\n');
  fs.symlinkSync(elsewhere, path.join(ws, 'vendor'), 'junction');
  const r = checkCitations('vendor/secret.env:9 and\n\nvendor/secret.env:1\n```\nTOKEN=abc\n```', [ws]);
  assert.deepEqual(r.citations.map((c) => c.status), ['outside', 'outside']);
  assert.match(r.citations[0].detail, /link out of the workspace/);
  assert.ok(!r.citations.some((c) => /lines?/.test(c.detail)), 'nothing about the file leaks');
  fs.mkdirSync(path.join(ws, 'lib'));
  fs.symlinkSync(path.join(ws, 'src'), path.join(ws, 'lib', 'src'), 'junction');
  assert.equal(checkCitations('lib/src/cart.js:3', [ws]).citations[0].status, 'ok', 'a link that stays inside is followed');
});

test('a Windows path read on another system is outside, not missing', () => {
  const ws = workspace();
  assert.deepEqual(locate('C:\\Users\\dana\\shop\\cart.js', [ws], 'linux'), { outside: true });
});

test('a file that cannot be read is unreadable, not an error', (t) => {
  const ws = workspace();
  const real = fs.readFileSync;
  t.after(() => {
    fs.readFileSync = real;
  });
  fs.readFileSync = (file, ...rest) => {
    if (String(file).endsWith('cart.js')) throw Object.assign(new Error('EPERM: operation not permitted'), { code: 'EPERM' });
    return real(file, ...rest);
  };
  const r = checkCitations('src/cart.js:3', [ws]);
  assert.equal(r.citations[0].status, 'unreadable');
  assert.match(r.citations[0].detail, /EPERM/);
  assert.equal(r.broken.length, 0);
});
