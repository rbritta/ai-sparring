'use strict';
const { ring, tmpDir, write } = require('./helpers');
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { main, parse } = require('../src/cli');

async function cli(args, { stdin = '', sdks } = {}) {
  const out = [];
  const err = [];
  const code = await main(args, { out: (s) => out.push(s), err: (s) => err.push(s), stdin: () => stdin, sdks });
  return { code, out: out.join('\n'), err: err.join('\n') };
}

// two command agents that are node scripts: alpha proposes, beta accepts on its second reply
function scriptedRing(topicName) {
  const r = ring();
  const topicDir = path.join(r.ring, topicName);
  const script = (name, replies) => {
    const file = path.join(r.root, `${name}.js`);
    write(file, `const fs = require('fs'); const n = fs.readdirSync(${JSON.stringify(topicDir)}).filter((f) => f.endsWith('-${name}.md')).length;
const replies = ${JSON.stringify(replies)}; process.stdin.resume(); process.stdin.on('end', () => process.stdout.write(replies[Math.min(n, replies.length - 1)]));`);
    return { name, kind: 'command', command: process.execPath, args: [file] };
  };
  const cfg = JSON.parse(fs.readFileSync(r.configFile, 'utf8'));
  cfg.agents = [script('alpha', ['Plan: see src/cart.js:7.\nDONE', 'Taken.\nDONE']), script('beta', ['One change: src/cart.js:70.\nDONE', 'Good.\nACCORD\nDONE'])];
  fs.writeFileSync(r.configFile, JSON.stringify(cfg));
  return r;
}

test('unknown commands and options are refused with the closest one (exit 2)', async () => {
  assert.deepEqual(await cli(['statuss', 'x']), { code: 2, out: '', err: 'ai-sparring: unknown command "statuss" (did you mean "status"?); run ai-sparring --help' });
  assert.match((await cli(['turn', 't', '--agnet', 'a'])).err, /unknown option --agnet \(did you mean --agent\?\)/);
  assert.match((await cli(['status', 't', '--json=yes'])).err, /--json is a switch/);
  assert.match((await cli(['spar', 't', '--max-turns', '0'])).err, /--max-turns must be a whole number/);
  assert.match((await cli(['turn'])).err, /turn needs <topic>/);
  assert.match((await cli(['turn', 'a', 'b'])).err, /unexpected argument "b"/);
  assert.match((await cli(['post', 'a', '--as', 'x', '--as', 'y'])).err, /--as given twice/);
  assert.deepEqual(parse(['turn', 't', '--agent=beta']), { command: 'turn', args: ['t'], opts: { agent: 'beta' } });
});

test('--help and --version', async () => {
  const help = await cli(['--help']);
  assert.equal(help.code, 0);
  for (const c of ['init', 'new', 'post', 'turn', 'spar', 'status', 'check', 'stats', 'protocol']) assert.match(help.out, new RegExp(`\\n  ${c} `));
  assert.equal((await cli(['--version'])).out, require('../package.json').version);
  const spar = await cli(['spar', '--help']);
  assert.equal(spar.code, 0);
  assert.match(spar.out, /^Usage: ai-sparring spar <topic>\n[\s\S]*Options: --max-turns <n>, --config <file>, --help/);
  assert.match((await cli(['init', '--help'])).out, /Options: --help/, 'init takes no --config');
});

test('init writes a starting sparring.json once', async () => {
  const dir = tmpDir();
  const first = await cli(['init', dir]);
  assert.equal(first.code, 0);
  assert.equal(JSON.parse(fs.readFileSync(path.join(dir, 'sparring.json'), 'utf8')).agents.length, 2);
  assert.match((await cli(['init', dir])).err, /exists; edit it instead/);
  assert.match((await cli(['init', tmpDir(), '--config', 'x.json'])).err, /init: unknown option --config/, 'an option it would ignore is refused');
});

test('new, spar, status and stats on a whole topic', async () => {
  const r = scriptedRing('rounding');
  const topic = path.join(r.ring, 'rounding');
  const made = await cli(['new', topic, '--brief', '-'], { stdin: 'Decide how to round the total.\n' });
  assert.equal(made.code, 0, made.err);
  assert.match(made.out, /with 001-dana\.md; next: alpha/);
  const run = await cli(['spar', topic]);
  assert.equal(run.code, 0, run.err);
  assert.match(run.out, /alpha wrote 002-alpha\.md in \d+s, 1 citation\n/);
  assert.match(run.out, /beta wrote 003-beta\.md in \d+s, 1 citation, 1 broken\n {4}src\/cart\.js:70 \(line 1\): past-end, src\/cart\.js has 10 lines/);
  assert.match(run.out, /beta wrote 005-beta\.md in \d+s, 0 citations: ACCORD\nstopped: the topic reached an accord/);
  const status = await cli(['status', topic]);
  assert.match(status.out, /^rounding: accord\n {2}messages: 5 \(alpha 2, beta 2, dana 1\)\n {2}last: 005-beta\.md, ACCORD/);
  assert.match(status.out, /broken citations in 003-beta\.md/);
  const json = JSON.parse((await cli(['status', topic, '--json'])).out);
  assert.equal(json.state, 'accord');
  const again = await cli(['turn', topic]);
  assert.deepEqual([again.code, again.err], [3, 'no turn: the topic reached an accord; a message from the human reopens it']);
  const idle = await cli(['spar', topic]);
  assert.deepEqual([idle.code, idle.out], [3, 'stopped: the topic reached an accord; a message from the human reopens it'], 'spar that ran no turn is "nothing to do"');
  const stats = await cli(['stats', r.ring]);
  assert.match(stats.out, /^1 topic in .*\n {2}reached an accord: 1 \(100%\); after one round: 0 \(0%\) of them\n {2}rounds: 2\.0 on average/);
});

test('new: the hint runs as printed, a topic folder may hold its own sparring.json, a missing brief creates nothing', async () => {
  const r = ring({ config: { agents: [{ name: 'alpha', kind: 'host' }, { name: 'beta', kind: 'host' }] } });
  const topic = path.join(r.ring, 'hosted');
  write(path.join(topic, 'sparring.json'), JSON.stringify({ maxRounds: 2 }));
  const made = await cli(['new', topic]);
  assert.equal(made.code, 0, made.err);
  assert.match(made.out, /alpha opens \(ai-sparring post .*hosted --as alpha\)/);
  const missing = path.join(r.ring, 'no-brief');
  assert.match((await cli(['new', missing, '--brief', path.join(r.root, 'nope.md')])).err, /no file .*nope\.md/);
  assert.equal(fs.existsSync(missing), false);
  const human = await cli(['post', topic, '--as', 'dana'], { stdin: 'Decide it.' });
  assert.equal(human.code, 0, human.err);
  assert.doesNotMatch((await cli(['status', topic])).out, /no done marker/, 'the human never writes DONE');
});

test('post and check: the host posts on its turn, check fails on a broken citation', async () => {
  const r = ring({ config: { agents: [{ name: 'alpha', kind: 'host' }, { name: 'beta', kind: 'host' }] } });
  const msg = path.join(r.root, 'msg.md');
  write(msg, 'See src/cart.js:3.\n\nDONE\n');
  assert.equal((await cli(['post', r.dir, '--as', 'alpha', '--file', msg])).out, 'posted 001-alpha.md, 1 citation');
  const wrong = await cli(['post', r.dir, '--as', 'alpha', '--file', msg]);
  assert.deepEqual([wrong.code, wrong.err], [3, "not posted: it is beta's turn, not alpha's"]);
  assert.match((await cli(['post', r.dir, '--file', msg])).err, /post needs --as/);
  const bad = await cli(['post', r.dir, '--as', 'beta'], { stdin: 'No: src/cart.js:30\nDONE' });
  assert.match(bad.out, /posted 002-beta\.md, 1 citation, 1 broken:\n {4}src\/cart\.js:30/);
  const check = await cli(['check', r.dir]);
  assert.equal(check.code, 1);
  assert.equal(check.out, `001-alpha.md: 1 citation\n002-beta.md: 1 citation, 1 broken\n    src/cart.js:30 (line 1): past-end, src/cart.js has 10 lines`);
  assert.equal((await cli(['check', r.dir, '--file', '001-alpha.md'])).code, 0);
  assert.match((await cli(['check', r.dir, '--file', '009-x.md'])).err, /no message 009-x\.md/);
  assert.equal((await cli(['turn', r.dir])).code, 3, 'a host is never called');
});

test('a turn prints the model and the tokens it reported', async () => {
  const r = ring({ config: { agents: [{ name: 'alpha', kind: 'claude' }, { name: 'beta', kind: 'host' }] }, messages: { '001-dana.md': 'Decide it.' } });
  const claude = {
    query: () => (async function* stream() {
      yield { type: 'assistant', message: { model: 'claude-test-1', content: [] } };
      yield { type: 'result', subtype: 'success', is_error: false, result: 'Plan.\nDONE', session_id: 's', usage: { input_tokens: 1200, output_tokens: 300 } };
    })(),
  };
  const t = await cli(['turn', r.dir], { sdks: { claude } });
  assert.equal(t.code, 0, t.err);
  assert.match(t.out, /^alpha wrote 002-alpha\.md in \d+s \(claude-test-1, 1200 tokens in, 300 out\), 0 citations$/);
});

test('protocol prints the rules for the topic', async () => {
  const r = ring();
  const p = await cli(['protocol', r.dir]);
  assert.match(p.out, /^## The rules/);
  assert.match(p.out, /at the request of Dana/);
});

test('a missing configuration is a usage error; an agent failure is exit 1', async () => {
  const lone = tmpDir();
  assert.equal((await cli(['status', path.join(lone, 't')])).code, 2);
  const r = ring({ messages: { '001-alpha.md': 'x\nDONE' } });
  const cfg = JSON.parse(fs.readFileSync(r.configFile, 'utf8'));
  cfg.agents[1].args = ['-e', 'process.exit(5)'];
  fs.writeFileSync(r.configFile, JSON.stringify(cfg));
  const failed = await cli(['turn', r.dir]);
  assert.equal(failed.code, 1);
  assert.match(failed.err, /command agent "beta" exited with 5/);
});

test('the bin runs and sets the exit code', () => {
  const r = spawnSync(process.execPath, [path.join(__dirname, '..', 'bin', 'sparring.js'), 'nope'], { encoding: 'utf8' });
  assert.equal(r.status, 2);
  assert.match(r.stderr, /unknown command "nope"/);
});
