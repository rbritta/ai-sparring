'use strict';
const { tmpDir, write, ring } = require('./helpers');
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { agents, createAgents, importInstalled } = require('../src/agents');
const { loadConfig, READ_TOOLS } = require('../src/config');
const { ConfigError } = require('../src/util');

function fakeClaudeSdk(result = {}) {
  const calls = [];
  return {
    calls,
    query({ prompt, options }) {
      calls.push({ prompt, options });
      return (async function* stream() {
        yield { type: 'assistant', message: { model: 'claude-test-1', content: [{ type: 'text', text: 'thinking' }] } };
        yield { type: 'result', subtype: 'success', is_error: false, result: 'Reply.\nDONE', session_id: 'sess-1', usage: { input_tokens: 10, output_tokens: 5 }, ...result };
      })();
    },
  };
}

test('claude: read-only tools only, nothing asked, no settings, the session resumed', async () => {
  const sdk = fakeClaudeSdk();
  const a = agents.claude({ name: 'claude', sdk, model: 'claude-test-1', effort: 'high' });
  const r = await a.reply({ prompt: 'p', session: null, cwd: '/w', roots: ['/w', '/docs'] });
  assert.deepEqual(r, { text: 'Reply.\nDONE', session: 'sess-1', model: 'claude-test-1', usage: { inputTokens: 10, outputTokens: 5 } });
  const o = sdk.calls[0].options;
  assert.deepEqual(o.tools, READ_TOOLS);
  assert.deepEqual(o.allowedTools, READ_TOOLS);
  assert.equal(o.permissionMode, 'dontAsk');
  assert.ok(o.disallowedTools.includes('Write') && o.disallowedTools.includes('Bash'));
  assert.deepEqual(o.settingSources, []);
  assert.deepEqual([o.mcpServers, o.strictMcpConfig], [{}, true], 'no MCP server, from options or settings');
  assert.equal(o.cwd, '/w');
  assert.deepEqual(o.additionalDirectories, ['/docs']);
  assert.equal(o.effort, 'high');
  assert.equal('resume' in o, false, 'a first turn starts a session');
  await a.reply({ prompt: 'p2', session: 'sess-1', cwd: '/w', roots: ['/w'] });
  assert.equal(sdk.calls[1].options.resume, 'sess-1');
});

test('claude: options cannot undo read-only', async () => {
  const sdk = fakeClaudeSdk();
  const a = agents.claude({ sdk, options: { tools: ['Bash'], permissionMode: 'bypassPermissions', maxTurns: 40, mcpServers: { fs: { command: 'fs-server' } }, strictMcpConfig: false } });
  await a.reply({ prompt: 'p', cwd: '/w', roots: ['/w'] });
  const o = sdk.calls[0].options;
  assert.deepEqual([o.tools, o.permissionMode, o.maxTurns, o.mcpServers, o.strictMcpConfig], [READ_TOOLS, 'dontAsk', 40, {}, true]);
  assert.throws(() => agents.claude({ sdk, tools: ['Read', 'Write'] }), /"Write" is not one of the reading tools/);
  assert.throws(() => agents.claude({ sdk, tools: ['Read', 'WebFetch'] }), /"WebFetch" is not one/);
});

test('claude: a failed session is an error, not a reply', async () => {
  const a = agents.claude({ sdk: fakeClaudeSdk({ subtype: 'error_max_turns', is_error: true }) });
  await assert.rejects(a.reply({ prompt: 'p', cwd: '/w' }), /session failed \(error_max_turns\)/);
  const none = agents.claude({ sdk: { query: () => (async function* empty() {})() } });
  await assert.rejects(none.reply({ prompt: 'p', cwd: '/w' }), /without a result/);
  await assert.rejects(agents.claude({ sdk: {} }).reply({ prompt: 'p', cwd: '/w' }), ConfigError);
});

function fakeCodexSdk(turn = {}) {
  const log = [];
  class Codex {
    constructor(opts) {
      log.push({ ctor: opts });
    }
    startThread(opts) {
      log.push({ start: opts });
      return thread(null);
    }
    resumeThread(id, opts) {
      log.push({ resume: id, opts });
      return thread(id);
    }
  }
  const thread = (id) => ({
    id: id || 'thread-1',
    async run(prompt, opts) {
      log.push({ run: prompt, signal: opts && opts.signal });
      return { items: [], finalResponse: 'Codex reply.\nDONE', usage: { input_tokens: 7, output_tokens: 3 }, ...turn };
    },
  });
  return { Codex, log };
}

test('codex: the read-only sandbox, no approvals, no network, the thread resumed', async () => {
  const sdk = fakeCodexSdk();
  const a = agents.codex({ sdk, model: 'gpt-test', effort: 'xhigh', codexPath: '/bin/codex' });
  const r = await a.reply({ prompt: 'p', session: null, cwd: '/w', roots: ['/w', '/docs'] });
  assert.deepEqual(r, { text: 'Codex reply.\nDONE', session: 'thread-1', model: 'gpt-test', usage: { inputTokens: 7, outputTokens: 3 } });
  assert.deepEqual(sdk.log[0], { ctor: { codexPathOverride: '/bin/codex' } });
  assert.deepEqual(sdk.log[1].start, {
    model: 'gpt-test',
    modelReasoningEffort: 'xhigh',
    workingDirectory: '/w',
    additionalDirectories: ['/docs'],
    skipGitRepoCheck: true,
    sandboxMode: 'read-only',
    approvalPolicy: 'never',
    networkAccessEnabled: false,
    webSearchMode: 'disabled',
  });
  await a.reply({ prompt: 'p2', session: 'thread-1', cwd: '/w', roots: ['/w'] });
  const resumed = sdk.log.find((e) => e.resume);
  assert.equal(resumed.resume, 'thread-1');
  assert.equal(resumed.opts.sandboxMode, 'read-only');
});

test('codex: a turn that changed a file is refused', async () => {
  const sdk = fakeCodexSdk({ items: [{ type: 'file_change', status: 'completed', changes: [{ path: 'src/a.js', kind: 'update' }] }] });
  await assert.rejects(agents.codex({ sdk }).reply({ prompt: 'p', cwd: '/w' }), /changed files in a read-only topic \(src\/a\.js\)/);
  const opts = fakeCodexSdk();
  await agents.codex({ sdk: opts, options: { sandboxMode: 'danger-full-access' } }).reply({ prompt: 'p', cwd: '/w' });
  assert.equal(opts.log[1].start.sandboxMode, 'read-only', 'options cannot undo read-only');
});

test('command: the prompt on stdin, the reply from stdout, a failure with its stderr', async () => {
  const echo = agents.command({ name: 'echo', command: process.execPath, args: ['-e', 'process.stdin.pipe(process.stdout)'] });
  assert.equal((await echo.reply({ prompt: 'hello\nDONE', cwd: process.cwd() })).text, 'hello\nDONE');
  const fail = agents.command({ name: 'fail', command: process.execPath, args: ['-e', 'console.error("quota exceeded"); process.exit(4)'] });
  await assert.rejects(fail.reply({ prompt: 'x', cwd: process.cwd() }), /exited with 4: quota exceeded/);
  const missing = agents.command({ name: 'missing', command: path.join(tmpDir(), 'no-such-program') });
  await assert.rejects(missing.reply({ prompt: 'x', cwd: process.cwd() }), /command agent "missing"/);
  const noisy = agents.command({ name: 'noisy', command: process.execPath, args: ['-e', 'for (let i = 1; i <= 30; i++) console.error("line " + i); process.exit(1)'] });
  await assert.rejects(noisy.reply({ prompt: 'x', cwd: process.cwd() }), (e) => /line 1\n/.test(e.message) && /line 30$/.test(e.message) && !/line 15/.test(e.message), 'the start and the end of stderr');
});

test('command: a .cmd script names the agent, and on Windows says how to run it', async () => {
  const dir = tmpDir();
  const shim = path.join(dir, 'my-agent.cmd');
  write(shim, '@echo off\r\nnode "%~dp0agent.js" %*\r\n');
  const a = agents.command({ name: 'shim', command: shim });
  await assert.rejects(a.reply({ prompt: 'x', cwd: dir }), (e) => /command agent "shim"/.test(e.message) && (process.platform !== 'win32' || /needs a shell/.test(e.message)));
});

test('fn: a function is an agent', async () => {
  const a = agents.fn('f', ({ prompt }) => `echo ${prompt}`);
  assert.deepEqual(await a.reply({ prompt: 'x' }), { text: 'echo x', session: null, model: null, usage: null });
  const b = agents.fn('g', () => ({ text: 't', session: 's', model: 'm' }));
  assert.deepEqual(await b.reply({}), { text: 't', session: 's', model: 'm', usage: null });
});

test('createAgents loads an SDK only on the first reply, from the project that installed it', async () => {
  const r = ring({ config: { agents: [{ name: 'c', kind: 'claude' }, { name: 'x', kind: 'codex' }, { name: 'h', kind: 'host' }] } });
  const config = loadConfig(r.dir);
  const made = createAgents(config, { cwd: tmpDir() });
  assert.deepEqual(Object.values(made).map((a) => a.kind), ['claude', 'codex', 'host']);
  await assert.rejects(made.c.reply({ prompt: 'p', cwd: r.ws }), /@anthropic-ai\/claude-agent-sdk is not installed/);
  // a fake package where the project keeps its node_modules, next to sparring.json
  const pkg = path.join(r.ring, 'node_modules', '@openai', 'codex-sdk');
  write(path.join(pkg, 'package.json'), JSON.stringify({ name: '@openai/codex-sdk', type: 'module', exports: { '.': { import: './dist/index.js', types: './dist/index.d.ts' } } }));
  write(path.join(pkg, 'dist', 'index.js'), "export class Codex { startThread() { return { id: 't', run: async () => ({ items: [], finalResponse: 'from the installed SDK\\nDONE', usage: null }) }; } }\n");
  assert.equal((await made.x.reply({ prompt: 'p', cwd: r.ws })).text, 'from the installed SDK\nDONE');
  const mod = await importInstalled('@openai/codex-sdk', [r.dir]);
  assert.equal(typeof mod.Codex, 'function');
  const passed = createAgents(config, { sdks: { claude: fakeClaudeSdk() } });
  assert.equal((await passed.c.reply({ prompt: 'p', cwd: r.ws })).text, 'Reply.\nDONE');
});
