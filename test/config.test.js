'use strict';
const { ring, write, tmpDir } = require('./helpers');
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { loadConfig, template } = require('../src/config');
const { ConfigError } = require('../src/util');

test('defaults: English, six rounds, questions stop the runner, DONE and ACCORD', () => {
  const r = ring();
  const c = loadConfig(r.dir);
  assert.deepEqual(c.agents.map((a) => a.name), ['alpha', 'beta']);
  assert.equal(c.human, 'dana');
  assert.equal(c.humanLabel, 'Dana');
  assert.equal(c.language, 'English');
  assert.equal(c.maxRounds, 6);
  assert.equal(c.stopOnQuestions, true);
  assert.deepEqual(c.workspace, [r.ws], 'workspace resolves against the folder of the file that names it');
  assert.deepEqual(c.markers, { done: ['DONE'], accord: ['ACCORD'] });
  assert.deepEqual(c.questions, ['Questions for Dana']);
  assert.equal(c.rules, null);
});

test('a topic file overrides its parent; agents merge by name', () => {
  const r = ring({ config: { agents: [{ name: 'alpha', kind: 'claude', model: 'm1' }, { name: 'beta', kind: 'codex' }], markers: { done: ['FINISHED'] } } });
  write(path.join(r.dir, 'sparring.json'), JSON.stringify({ agents: [{ name: 'beta', effort: 'xhigh' }], maxRounds: 3, language: 'Portuguese', markers: { accord: ['AGREED'] } }));
  const c = loadConfig(r.dir);
  assert.deepEqual(c.agents, [{ name: 'alpha', kind: 'claude', model: 'm1' }, { name: 'beta', kind: 'codex', effort: 'xhigh' }]);
  assert.equal(c.maxRounds, 3);
  assert.equal(c.language, 'Portuguese');
  assert.deepEqual(c.markers, { done: ['DONE', 'FINISHED'], accord: ['ACCORD', 'AGREED'] });
  assert.equal(c.files.length, 2);
});

test('--config uses that file alone', () => {
  const r = ring();
  const other = path.join(tmpDir(), 'x.json');
  write(other, JSON.stringify({ agents: [{ name: 'a', kind: 'host' }, { name: 'b', kind: 'host' }] }));
  const c = loadConfig(r.dir, { file: other });
  assert.deepEqual(c.agents.map((a) => a.name), ['a', 'b']);
  assert.equal(c.human, 'human');
  assert.equal(c.humanLabel, 'the human');
  assert.deepEqual(c.questions, ['Questions for the human']);
});

test('house rules are read from a file next to the configuration', () => {
  const r = ring({ config: { rules: 'house.md' } });
  write(path.join(r.ring, 'house.md'), '- Tests run only with the guard.\n');
  assert.deepEqual(loadConfig(r.dir).rules, { file: path.join(r.ring, 'house.md'), text: '- Tests run only with the guard.' });
});

function refused(config, pattern) {
  const r = ring({ config });
  assert.throws(() => loadConfig(r.dir), (e) => e instanceof ConfigError && pattern.test(e.message));
}

test('a typo is an error with the closest valid key, never a silent default', () => {
  refused({ maxRound: 3 }, /unknown key "maxRound" \(did you mean "maxRounds"\?\)/);
  refused({ agents: [{ name: 'a', kind: 'codex', efort: 'high' }, { name: 'b', kind: 'host' }] }, /unknown key "efort" \(did you mean "effort"\?\)/);
  refused({ markers: { dones: ['X'] } }, /unknown key "dones"/);
  refused({ agents: [{ name: 'a', kind: 'gpt' }, { name: 'b', kind: 'host' }] }, /kind "gpt"; use one of claude, codex, command, host/);
});

test('values are checked', () => {
  refused({ agents: [{ name: 'a', kind: 'host' }] }, /at least two agents/);
  refused({ agents: [{ name: 'a', kind: 'host' }, { name: 'a', kind: 'host' }] }, /two agents are named "a"/);
  refused({ agents: [{ name: 'Alpha', kind: 'host' }, { name: 'b', kind: 'host' }] }, /agent name "Alpha"/);
  refused({ human: 'alpha' }, /names both the human and an agent/);
  refused({ human: 'Dana Smith' }, /human "Dana Smith"/);
  refused({ maxRounds: 0 }, /maxRounds must be a whole number/);
  refused({ maxRounds: 2.5 }, /maxRounds/);
  refused({ workspace: [] }, /workspace is a folder or a list/);
  refused({ stopOnQuestions: 'yes' }, /stopOnQuestions must be true or false/);
  refused({ rules: 'missing.md' }, /rules file .* does not exist/);
  refused({ agents: [{ name: 'a', kind: 'command' }, { name: 'b', kind: 'host' }] }, /needs "command"/);
  refused({ agents: [{ name: 'a', kind: 'claude', settingSources: ['all'] }, { name: 'b', kind: 'host' }] }, /settingSources/);
});

test('an agent can only be given reading tools', () => {
  refused({ agents: [{ name: 'a', kind: 'claude', tools: ['Read', 'Edit'] }, { name: 'b', kind: 'host' }] }, /"Edit" is not one of the reading tools/);
  refused({ agents: [{ name: 'a', kind: 'claude', tools: ['Bash'] }, { name: 'b', kind: 'host' }] }, /"Bash" is not one/);
  for (const tool of ['WebFetch', 'WebSearch', 'Task', 'Agent', 'mcp__github__create_issue']) {
    refused({ agents: [{ name: 'a', kind: 'claude', tools: ['Read', tool] }, { name: 'b', kind: 'host' }] }, new RegExp(`"${tool}" is not one`));
  }
  assert.deepEqual(loadConfig(ring({ config: { agents: [{ name: 'a', kind: 'claude', tools: ['Read'] }, { name: 'b', kind: 'host' }] } }).dir).agents[0].tools, ['Read']);
});

test('a workspace folder that does not exist is an error, not a silent empty workspace', () => {
  refused({ workspace: ['../srcc'] }, /workspace folder .*srcc does not exist/);
});

test('no configuration, or one that is not JSON, is a ConfigError', () => {
  const lone = tmpDir();
  assert.throws(() => loadConfig(path.join(lone, 'topic')), /no sparring.json/);
  const r = ring();
  fs.writeFileSync(r.configFile, '{ nope');
  assert.throws(() => loadConfig(r.dir), (e) => e instanceof ConfigError && /not valid JSON/.test(e.message));
});

test('the template is a valid configuration', () => {
  const dir = tmpDir();
  write(path.join(dir, 'sparring', 'sparring.json'), JSON.stringify(template()));
  const c = loadConfig(path.join(dir, 'sparring', 't'));
  assert.deepEqual(c.agents.map((a) => a.kind), ['claude', 'codex']);
  assert.deepEqual(c.workspace, [dir]);
});
