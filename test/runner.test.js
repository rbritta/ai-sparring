'use strict';
const { ring, write, scripted } = require('./helpers');
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { loadConfig } = require('../src/config');
const { runTurn, spar, post, topicStatus, nextAgent } = require('../src/runner');
const { readSessions } = require('../src/topic');

const OPEN = 'Proposal: charge tax once on the total, as src/cart.js:7 does.\n\nDONE\n';

test('turns go round the agents in order; the human does not take a turn', () => {
  const r = ring({ config: { agents: [{ name: 'alpha', kind: 'host' }, { name: 'beta', kind: 'host' }, { name: 'gamma', kind: 'host' }] } });
  const c = loadConfig(r.dir);
  const m = (speaker) => ({ speaker });
  assert.equal(nextAgent(c, []).name, 'alpha');
  assert.equal(nextAgent(c, [m('alpha')]).name, 'beta');
  assert.equal(nextAgent(c, [m('alpha'), m('beta'), m('gamma')]).name, 'alpha');
  assert.equal(nextAgent(c, [m('dana')]).name, 'alpha', 'a brief from the human: the first agent opens');
  assert.equal(nextAgent(c, [m('alpha'), m('dana')]).name, 'beta', 'after the human, the agent after the last one that spoke');
});

test('one turn: the reply is saved as the next message, its citations checked, its session kept', async () => {
  const r = ring({ messages: { '001-alpha.md': OPEN } });
  const c = loadConfig(r.dir);
  const beta = scripted('beta', ['The rate is in src/cart.js:3 and src/cart.js:99 does not exist.\n\nDONE']);
  const res = await runTurn(r.dir, { config: c, agents: { beta } });
  assert.equal(res.ok, true);
  assert.equal(res.file, '002-beta.md');
  assert.equal(res.agent, 'beta');
  assert.equal(res.done, true);
  assert.equal(res.accord, false);
  assert.equal(res.citations, 2);
  assert.deepEqual(res.broken.map((b) => b.raw), ['src/cart.js:99']);
  assert.equal(res.resumed, false);
  assert.match(fs.readFileSync(path.join(r.dir, '002-beta.md'), 'utf8'), /^The rate is in/);
  assert.deepEqual(readSessions(r.dir), { beta: 'beta-session' });
  const call = beta.calls[0];
  assert.equal(call.cwd, r.ws);
  assert.deepEqual(call.roots, [r.ws]);
  assert.equal(call.session, null);
  assert.match(call.prompt, /## The rules/, 'a first turn carries the protocol');
  assert.match(call.prompt, /<message file="001-alpha.md" from="alpha">/);
  assert.match(call.prompt, /saved as 002-beta\.md/);
  assert.match(call.prompt, /reply 1 of 6/);
});

test('a resumed agent gets only what is new, and the broken citations of its own last message', async () => {
  const r = ring({ messages: { '001-alpha.md': OPEN } });
  const c = loadConfig(r.dir);
  const beta = scripted('beta', ['First: src/cart.js:42 is wrong.\nDONE', 'Second.\nDONE']);
  await runTurn(r.dir, { config: c, agents: { beta } });
  await post(r.dir, { config: c, as: 'dana', text: 'Keep it simple.' });
  const alpha = scripted('alpha', ['Fine, see src/cart.js:5.\nDONE']);
  await runTurn(r.dir, { config: c, agents: { alpha } });
  const res = await runTurn(r.dir, { config: c, agents: { beta } });
  assert.equal(res.resumed, true);
  const prompt = beta.calls[1].prompt;
  assert.equal(beta.calls[1].session, 'beta-session');
  assert.doesNotMatch(prompt, /## The rules/, 'a resumed agent already has the protocol');
  assert.doesNotMatch(prompt, /001-alpha\.md/, 'nor the messages it already read');
  assert.match(prompt, /003-dana\.md" from="dana, the human"/);
  assert.match(prompt, /004-alpha\.md/);
  assert.match(prompt, /Your last message, 002-beta\.md:\n- `src\/cart\.js:42`/);
  assert.match(prompt, /reply 1 of 6/, 'the human wrote: the count starts again');
});

test('the agent whose turn it is not, and a host, are not called', async () => {
  const r = ring({ config: { agents: [{ name: 'alpha', kind: 'host' }, { name: 'beta', kind: 'command', command: 'x' }] }, messages: { '001-alpha.md': OPEN } });
  const c = loadConfig(r.dir);
  const alpha = scripted('alpha', ['x']);
  const notYours = await runTurn(r.dir, { config: c, agents: { alpha, beta: scripted('beta', ['y\nDONE']) }, agent: 'alpha' });
  assert.deepEqual([notYours.ok, notYours.reason], [false, "it is beta's turn, not alpha's"]);
  await runTurn(r.dir, { config: c, agents: { beta: scripted('beta', ['y\nDONE']) } });
  const host = await runTurn(r.dir, { config: c, agents: { alpha } });
  assert.deepEqual([host.ok, host.state, host.host], [false, 'host', 'alpha']);
  assert.equal(alpha.calls.length, 0);
  await assert.rejects(runTurn(r.dir, { config: c, agents: {}, agent: 'zeta' }), /no agent "zeta"/);
});

test('an accord stops the topic until the human writes again', async () => {
  const r = ring({ messages: { '001-alpha.md': OPEN } });
  const c = loadConfig(r.dir);
  await runTurn(r.dir, { config: c, agents: { beta: scripted('beta', ['Agreed.\n\nACCORD\nDONE']) } });
  assert.equal(topicStatus(r.dir, c).state, 'accord');
  const stopped = await runTurn(r.dir, { config: c, agents: { alpha: scripted('alpha', ['x']) } });
  assert.deepEqual([stopped.ok, stopped.state], [false, 'accord']);
  post(r.dir, { config: c, as: 'dana', text: 'Wait, what about refunds?' });
  assert.equal(topicStatus(r.dir, c).state, 'open');
  assert.equal(topicStatus(r.dir, c).next.name, 'alpha');
});

test('an agent cannot close a topic alone: every agent speaks before an accord stands', async () => {
  const r = ring({ messages: { '001-dana.md': 'Proposal: round once, at the end. Agree?' } });
  const c = loadConfig(r.dir);
  const alpha = scripted('alpha', ['Agreed with the brief.\n\nACCORD\nDONE']);
  const beta = scripted('beta', ['I checked src/cart.js:7: it rounds once already.\n\nACCORD\nDONE']);
  const run = await spar(r.dir, { config: c, agents: { alpha, beta } });
  assert.deepEqual(run.turns.map((t) => t.file), ['002-alpha.md', '003-beta.md'], 'beta was called after alpha signed the brief');
  assert.equal(run.stop.state, 'accord');
  const own = ring({ messages: { '001-dana.md': 'Decide the rounding.', '002-alpha.md': 'Proposal: round once.\n\nACCORD\nDONE' } });
  assert.equal(topicStatus(own.dir, loadConfig(own.dir)).state, 'open', 'an agent that signs its own proposal waits for the other');
  assert.equal(topicStatus(own.dir, loadConfig(own.dir)).next.name, 'beta');
});

test('questions for the human stop the runner, unless stopOnQuestions is off', async () => {
  const ask = 'Two ways to go.\n\n## Questions for Dana\n\n1. Which one?\n\nDONE';
  const r = ring({ messages: { '001-alpha.md': OPEN } });
  const c = loadConfig(r.dir);
  await runTurn(r.dir, { config: c, agents: { beta: scripted('beta', [ask]) } });
  assert.equal(topicStatus(r.dir, c).state, 'questions');
  assert.equal((await runTurn(r.dir, { config: c, agents: {} })).state, 'questions');
  const loose = ring({ config: { stopOnQuestions: false }, messages: { '001-alpha.md': OPEN, '002-beta.md': ask } });
  assert.equal(topicStatus(loose.dir, loadConfig(loose.dir)).state, 'open');
});

test('the cap: each agent replies at most maxRounds times between two messages from the human', async () => {
  const r = ring({ config: { maxRounds: 2 } });
  const c = loadConfig(r.dir);
  const agents = { alpha: scripted('alpha', ['a\nDONE']), beta: scripted('beta', ['b\nDONE']) };
  const run = await spar(r.dir, { config: c, agents });
  assert.equal(run.turns.length, 4);
  assert.equal(run.stop.state, 'capped');
  assert.equal(run.status.state, 'capped');
  post(r.dir, { config: c, as: 'dana', text: 'One more round each.' });
  const again = await spar(r.dir, { config: c, agents });
  assert.equal(again.turns.length, 4, 'the human reopened it with a fresh count');
});

test('spar stops at an accord, at maxTurns, and at a host', async () => {
  const r = ring();
  const c = loadConfig(r.dir);
  const agents = { alpha: scripted('alpha', ['plan\nDONE', 'tweak\nDONE']), beta: scripted('beta', ['change one thing\nDONE', 'good\nACCORD\nDONE']) };
  const seen = [];
  const run = await spar(r.dir, { config: c, agents, onTurn: (t) => seen.push(t.file) });
  assert.deepEqual(seen, ['001-alpha.md', '002-beta.md', '003-alpha.md', '004-beta.md']);
  assert.equal(run.stop.state, 'accord');
  const r2 = ring();
  assert.equal((await spar(r2.dir, { config: loadConfig(r2.dir), agents, maxTurns: 1 })).turns.length, 1);
});

test('a failing or empty agent writes nothing', async () => {
  const r = ring({ messages: { '001-alpha.md': OPEN } });
  const c = loadConfig(r.dir);
  await assert.rejects(runTurn(r.dir, { config: c, agents: { beta: scripted('beta', [() => { throw new Error('rate limited'); }]) } }), /rate limited/);
  await assert.rejects(runTurn(r.dir, { config: c, agents: { beta: scripted('beta', ['   ']) } }), /empty reply; nothing was saved/);
  assert.deepEqual(fs.readdirSync(r.dir).filter((f) => f.endsWith('.md')), ['001-alpha.md']);
});

test('a session that fails to resume is dropped, so the next turn starts fresh', async () => {
  const r = ring({ messages: { '001-alpha.md': OPEN } });
  const c = loadConfig(r.dir);
  fs.mkdirSync(path.join(r.dir, '.sparring'), { recursive: true });
  fs.writeFileSync(path.join(r.dir, '.sparring', 'sessions.json'), JSON.stringify({ beta: 'from-another-machine' }));
  const beta = scripted('beta', [() => { throw new Error('No conversation found with session ID: from-another-machine'); }, 'Fresh look.\nDONE']);
  await assert.rejects(runTurn(r.dir, { config: c, agents: { beta } }), /No conversation found.*it was dropped, and the next turn starts a new one/);
  assert.deepEqual(readSessions(r.dir), {});
  const res = await runTurn(r.dir, { config: c, agents: { beta } });
  assert.equal(res.ok, true);
  assert.equal(beta.calls[1].session, null);
  assert.match(beta.calls[1].prompt, /## The rules/, 'a fresh session gets the protocol and the whole topic');
});

test('citations are checked again when the workspace changed', async () => {
  const r = ring({ messages: { '001-alpha.md': OPEN } });
  const c = loadConfig(r.dir);
  const wrong = { ...c, workspace: [path.join(r.root, 'elsewhere')] };
  fs.mkdirSync(wrong.workspace[0]);
  await runTurn(r.dir, { config: wrong, agents: { beta: scripted('beta', ['src/cart.js:3 sets it.\nDONE']) } });
  assert.equal(topicStatus(r.dir, wrong).broken.length, 2, 'both citations are missing from the wrong workspace');
  assert.equal(topicStatus(r.dir, c).broken.length, 0, 'the right workspace finds them');
  const alpha = scripted('alpha', ['ok\nDONE']);
  await runTurn(r.dir, { config: c, agents: { alpha } });
  assert.doesNotMatch(alpha.calls[0].prompt, /Broken citations/, 'the next prompt is not told of breaks that were the workspace\'s');
});

test('a reply that loses its number to another writer is kept, not posted, and nothing is overwritten', async () => {
  const r = ring({ messages: { '001-alpha.md': OPEN } });
  const c = loadConfig(r.dir);
  const beta = scripted('beta', [() => {
    write(path.join(r.dir, '002-dana.md'), 'I wrote meanwhile.\n');
    return 'my reply\nDONE';
  }]);
  await assert.rejects(runTurn(r.dir, { config: c, agents: { beta } }), /kept in .*unsaved.*beta\.md and not posted/);
  assert.equal(fs.readFileSync(path.join(r.dir, '002-dana.md'), 'utf8'), 'I wrote meanwhile.\n');
  const kept = fs.readdirSync(path.join(r.dir, '.sparring', 'unsaved'));
  assert.equal(kept.length, 1);
  assert.equal(fs.readFileSync(path.join(r.dir, '.sparring', 'unsaved', kept[0]), 'utf8'), 'my reply\nDONE');
});

test('messages from someone not in sparring.json stop the runner', async () => {
  const r = ring({ messages: { '001-alpha.md': OPEN, '002-mallory.md': 'hi' } });
  await assert.rejects(runTurn(r.dir, { config: loadConfig(r.dir), agents: {} }), /messages from mallory/);
});

test('post: the human any time, a host on its turn, other agents never', () => {
  const r = ring({ config: { agents: [{ name: 'alpha', kind: 'host' }, { name: 'beta', kind: 'command', command: 'x' }] } });
  const c = loadConfig(r.dir);
  assert.equal(post(r.dir, { config: c, as: 'alpha', text: OPEN }).file, '001-alpha.md');
  assert.deepEqual(post(r.dir, { config: c, as: 'alpha', text: 'again' }), { ok: false, state: 'open', reason: "it is beta's turn, not alpha's" });
  assert.throws(() => post(r.dir, { config: c, as: 'beta', text: 'x' }), /the runner calls it/);
  assert.throws(() => post(r.dir, { config: c, as: 'zed', text: 'x' }), /neither the human/);
  assert.throws(() => post(r.dir, { config: c, as: 'dana', text: '  ' }), /empty/);
  const human = post(r.dir, { config: c, as: 'dana', text: 'See src/cart.js:400.' });
  assert.equal(human.file, '002-dana.md');
  assert.equal(human.broken.length, 1, 'a poster sees broken citations at once');
});

test('status reports rounds, the last message and broken citations', async () => {
  const r = ring({ messages: { '001-alpha.md': 'src/cart.js:77\nDONE', '002-beta.md': 'no marker' } });
  const c = loadConfig(r.dir);
  await post(r.dir, { config: c, as: 'dana', text: 'go on' });
  const s = topicStatus(r.dir, c);
  assert.equal(s.state, 'open');
  assert.deepEqual(s.rounds, { alpha: 1, beta: 1 });
  assert.deepEqual(s.next, { name: 'alpha', kind: 'command', round: 1, maxRounds: 6 });
  assert.equal(s.last.file, '003-dana.md');
  assert.equal(s.messages[1].done, false);
  assert.deepEqual(s.broken.map((b) => b.file), ['001-alpha.md'], 'a message saved by hand is checked too, without writing');
  assert.equal(fs.existsSync(path.join(r.dir, '.sparring', 'checks', '001-alpha.md.json')), false);
  assert.equal(topicStatus(r.dir, c, { check: false }).broken.length, 0, 'without check, only saved checks: what stats uses');
});

test('two files with one number are an error to fix, not a guess', () => {
  const r = ring({ messages: { '001-alpha.md': 'a', '001-beta.md': 'b' } });
  assert.throws(() => topicStatus(r.dir, loadConfig(r.dir)), /share the number 1/);
});
