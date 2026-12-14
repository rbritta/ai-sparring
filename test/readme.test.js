'use strict';
// The README and docs/ held to the code: the example's output, the commands, the configuration keys and
// the eval counts they show must be what the code does.
const { tmpDir, write, ring, scripted } = require('./helpers');
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { main, parse } = require('../src/cli');
const { loadConfig } = require('../src/config');

const ROOT = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8').replace(/\r\n?/g, '\n');
const README = read('README.md');
const EXAMPLE = 'examples/bookshop/sparring/double-charge';

async function cli(args) {
  const out = [];
  const code = await main(args, { out: (s) => out.push(s), err: (s) => out.push(s), stdin: () => '' });
  return { code, out: out.join('\n') };
}

/** The fenced block that holds `marker`, or else the first one after it. */
function fenceAfter(text, marker) {
  const at = text.indexOf(marker);
  assert.ok(at >= 0, `the README has ${marker}`);
  const before = text.slice(0, at);
  const opens = (before.match(/^```/gm) || []).length;
  const from = opens % 2 === 1 ? before.lastIndexOf('```') : at;
  return text.slice(from).match(/```\w*\n([\s\S]*?)```/)[1];
}

test('the check output the README shows is what the example gives', async () => {
  const block = fenceAfter(README, `$ npx ai-sparring check ${EXAMPLE}`);
  const shown = block.split('\n').slice(1).join('\n').trimEnd();
  const prev = process.cwd();
  process.chdir(ROOT);
  try {
    const r = await cli(['check', EXAMPLE]);
    assert.equal(r.code, 1, 'one citation is broken on purpose');
    assert.equal(r.out, shown);
  } finally {
    process.chdir(prev);
  }
});

test('the example topic ends in an accord, between the agents and the human the README names', async () => {
  const r = await cli(['status', path.join(ROOT, EXAMPLE)]);
  assert.match(r.out, /^double-charge: accord\n {2}messages: 5 \(claude 2, codex 2, dana 1\)/);
  const files = fs.readdirSync(path.join(ROOT, EXAMPLE)).filter((f) => f.endsWith('.md'));
  for (const f of files) assert.ok(README.includes(f), `the README lists ${f}`);
});

test('every command the README and the CLI reference show exists, and the quick start parses', () => {
  const docs = read('docs/cli.md');
  for (const name of ['init', 'new', 'post', 'turn', 'spar', 'status', 'check', 'stats', 'protocol']) {
    assert.match(README, new RegExp(`\\| \`${name}[ \`]`), `the README's table has ${name}`);
    assert.match(docs, new RegExp(`### \`${name}[ \`]`), `docs/cli.md has ${name}`);
  }
  const quick = fenceAfter(README, '## Quick start').split('\n').filter((l) => l.startsWith('npx ai-sparring '));
  assert.equal(quick.length, 4);
  for (const line of quick) {
    const args = line.replace(/#.*$/, '').trim().split(/\s+/).slice(2);
    assert.doesNotThrow(() => parse(args), line);
  }
});

test('docs/cli.md lists every key sparring.json accepts, and the README the main ones', () => {
  const src = read('src/config.js');
  const top = JSON.parse(src.match(/const TOP_KEYS = (\[[^\]]+\])/)[1].replace(/'/g, '"')).filter((k) => k !== '$schema');
  const docs = read('docs/cli.md');
  for (const k of top) assert.match(docs, new RegExp(`\\| \`${k}\` \\|`), `docs/cli.md has ${k}`);
  for (const k of top.filter((k) => k !== 'questions')) assert.match(README, new RegExp(`\\| \`${k}\` \\|`), `the README has ${k}`);
  for (const k of ['name', 'kind', 'model', 'effort', 'tools', 'settingSources', 'codexPath']) assert.match(docs, new RegExp(`\\| \`${k}\``), `docs/cli.md has agent key ${k}`);
});

test('the host configuration the README shows is valid', () => {
  const json = fenceAfter(README, '## With Claude Code');
  const dir = tmpDir();
  write(path.join(dir, 'sparring', 'sparring.json'), json);
  const c = loadConfig(path.join(dir, 'sparring', 't'));
  assert.deepEqual(c.agents.map((a) => a.kind), ['host', 'codex']);
});

test('the eval counts the README and evals/README.md give are the suite\'s', () => {
  const suite = read('evals/suite.js');
  const planted = (suite.match(/^ {4}planted\(/gm) || []).length;
  const sound = (suite.match(/^ {4}sound\(/gm) || []).length;
  assert.deepEqual([planted, sound], [8, 5]);
  assert.match(README, new RegExp(`${planted + sound} opening messages`));
  assert.match(README, new RegExp(`Planted \\(${planted} cases\\)`));
  assert.match(README, new RegExp(`Sound \\(${sound} cases\\)`));
  const evals = read('evals/README.md');
  assert.match(evals, new RegExp(`\\| \`planted\` \\| ${planted} \\|`));
  assert.match(evals, new RegExp(`\\| \`sound\` \\| ${sound} \\|`));
  assert.match(evals, new RegExp(`${planted + sound} cases, three attempts each, for each of the two targets, so ${(planted + sound) * 3 * 2} agent turns`));
});

test('the library example in docs/library.md runs as written', async () => {
  const code = read('docs/library.md').match(/## A topic in a script\n\n```js\n([\s\S]*?)```/)[1].replace(/^decide\(.*$/m, '');
  const r = ring();
  const agents = { alpha: scripted('alpha', ['Plan: see src/cart.js:7.\nDONE']), beta: scripted('beta', ['Checked src/cart.js:7.\n\nACCORD\nDONE']) };
  const lib = { ...require('..'), createAgents: () => agents };
  const decide = new Function('require', 'console', `${code}\nreturn decide;`)((m) => (m === 'ai-sparring' ? lib : require(m)), { log() {} });
  const result = await decide(path.join(r.ring, 'retry-policy'), 'Decide how checkout retries a busy provider.');
  assert.deepEqual(result, { turns: 2, why: 'the topic reached an accord; a message from the human reopens it' });
});

test('the protocol file is shipped with the package', () => {
  const pkg = JSON.parse(read('package.json'));
  for (const f of ['PROTOCOL.md', 'skill/', 'src/', 'bin/', 'index.d.ts']) assert.ok(pkg.files.includes(f), f);
});
