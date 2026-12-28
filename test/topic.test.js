'use strict';
const { tmpDir, write } = require('./helpers');
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const topic = require('../src/topic');
const { writeNew, writeAtomic, closest } = require('../src/util');

test('messages sort by number, past 999, and other files are ignored', () => {
  const dir = tmpDir();
  for (const f of ['1000-beta.md', '999-alpha.md', '002-alpha.md', 'notes.md', '003-Alpha.md', '004-a b.md', '005-x.txt']) write(path.join(dir, f), 'x');
  assert.deepEqual(topic.listMessages(dir).map((m) => m.file), ['002-alpha.md', '999-alpha.md', '1000-beta.md']);
  assert.equal(topic.writeMessage(dir, 'alpha', 'next').file, '1001-alpha.md');
});

test('the first message is 001, and a message ends with one newline', () => {
  const dir = tmpDir();
  const m = topic.writeMessage(dir, 'dana', 'Hello.\n\n\n');
  assert.equal(m.file, '001-dana.md');
  assert.equal(fs.readFileSync(m.path, 'utf8'), 'Hello.\n');
});

test('a long run of spaces inside a message does not slow the write', () => {
  const dir = tmpDir();
  // a trailing-space regex (\s+$) retried the run from each of its spaces: seconds at this size
  const text = `a${' '.repeat(150_000)}b  \n`;
  const start = performance.now();
  const m = topic.writeMessage(dir, 'dana', text);
  assert.ok(performance.now() - start < 1000, 'written in time linear in the message');
  assert.equal(fs.readFileSync(m.path, 'utf8'), `${text.trimEnd()}\n`);
});

test('a message is never overwritten', () => {
  const dir = tmpDir();
  const file = path.join(dir, '001-alpha.md');
  writeNew(file, 'first');
  assert.throws(() => writeNew(file, 'second'), (e) => e.code === 'EEXIST');
  assert.equal(fs.readFileSync(file, 'utf8'), 'first');
  assert.deepEqual(fs.readdirSync(dir), ['001-alpha.md'], 'no temp file is left behind');
  assert.throws(() => topic.writeMessage(dir, 'beta', 'x', { expect: 1 }), /the topic changed: the next number is not 1/);
});

test('two writers that read the same last number never both use it', () => {
  const dir = tmpDir();
  topic.writeMessage(dir, 'dana', 'brief');
  // another writer read "1" as the last number too, and took 2 first
  fs.mkdirSync(path.join(dir, '.sparring', 'claims'), { recursive: true });
  fs.writeFileSync(path.join(dir, '.sparring', 'claims', '002'), '');
  assert.throws(() => topic.writeMessage(dir, 'alpha', 'reply', { expect: 2 }), (e) => e.code === 'EEXIST', 'a turn that lost its number is not posted');
  const posted = topic.writeMessage(dir, 'dana', 'more');
  assert.equal(posted.file, '003-dana.md', 'a post takes the next free number');
  fs.writeFileSync(path.join(dir, '002-beta.md'), 'the other writer lands');
  assert.deepEqual(topic.listMessages(dir).map((m) => m.file), ['001-dana.md', '002-beta.md', '003-dana.md']);
});

test('sessions and checks live under .sparring, written atomically', () => {
  const dir = tmpDir();
  assert.deepEqual(topic.readSessions(dir), {});
  topic.saveSession(dir, 'codex', 'thread-9');
  topic.saveSession(dir, 'claude', 'sess-1');
  assert.deepEqual(topic.readSessions(dir), { codex: 'thread-9', claude: 'sess-1' });
  topic.saveSession(dir, 'codex', null);
  assert.deepEqual(topic.readSessions(dir), { claude: 'sess-1' });
  topic.saveCheck(dir, '001-a.md', { checked: 0, broken: [] });
  assert.deepEqual(topic.readCheck(dir, '001-a.md'), { checked: 0, broken: [] });
  assert.equal(topic.readCheck(dir, '002-a.md'), null);
  writeAtomic(path.join(dir, 'x.json'), '1');
  writeAtomic(path.join(dir, 'x.json'), '2');
  assert.equal(fs.readFileSync(path.join(dir, 'x.json'), 'utf8'), '2');
});

test('closest suggests near names only', () => {
  assert.equal(closest('agnet', ['agent', 'file']), 'agent');
  assert.equal(closest('zzzzzz', ['agent', 'file']), null);
});
