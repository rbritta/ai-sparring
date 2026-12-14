'use strict';
// The agents a topic can call. Each one is `{ name, kind, model, reply({ prompt, session, cwd, roots,
// signal }) }` and answers with `{ text, session, model, usage }`. Every built-in agent is read-only by
// construction: Claude gets only tools that read, Codex runs in its read-only sandbox, and a reply from
// Codex that changed a file is refused. The SDKs are not dependencies: pass the module, or let the CLI
// load it from where your project installed it.

const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { pathToFileURL } = require('node:url');
const { ConfigError } = require('./util');
const { READ_TOOLS, WRITE_TOOLS } = require('./config');
const SDK = { claude: '@anthropic-ai/claude-agent-sdk', codex: '@openai/codex-sdk' };

const clean = (obj) => Object.fromEntries(Object.entries(obj).filter(([, v]) => v !== undefined));

/** `sdk` may be the module, a promise of it, or a function that returns either: loaded on first use. */
async function resolveSdk(sdk, what) {
  const mod = await (typeof sdk === 'function' ? sdk() : sdk);
  if (!mod) throw new ConfigError(`${what} needs \`sdk\`: the ${what === 'claude' ? SDK.claude : SDK.codex} module`);
  return mod;
}

function linkSignal(signal) {
  const controller = new AbortController();
  if (signal) {
    if (signal.aborted) controller.abort(signal.reason);
    else signal.addEventListener('abort', () => controller.abort(signal.reason), { once: true });
  }
  return controller;
}

/**
 * Claude, through the Claude Agent SDK (`query`). It reads with Read, Grep and Glob (or some of them, in
 * `tools`), may use nothing else, no MCP server included, loads no settings files unless `settingSources`
 * says so, and resumes its session between turns.
 */
function claudeAgent({ name = 'claude', sdk, model, effort, tools = READ_TOOLS, settingSources = [], options = {} } = {}) {
  const other = tools.find((t) => !READ_TOOLS.includes(t));
  if (other) throw new ConfigError(`claude agent "${name}": "${other}" is not one of the reading tools (${READ_TOOLS.join(', ')}); agents in a topic only read`);
  return {
    name,
    kind: 'claude',
    model: model || null,
    async reply({ prompt, session, cwd, roots = [], signal }) {
      const mod = await resolveSdk(sdk, 'claude');
      if (typeof mod.query !== 'function') throw new ConfigError(`claude agent "${name}": \`sdk\` has no query(); pass the ${SDK.claude} module`);
      const abortController = linkSignal(signal);
      let result = null;
      let answeredBy = null;
      for await (const message of mod.query({
        prompt,
        options: clean({
          ...options,
          model,
          effort,
          cwd,
          additionalDirectories: roots.filter((r) => path.resolve(r) !== path.resolve(cwd)),
          // read-only, whatever `options` said: only reading tools exist, they need no prompt, no MCP
          // server is loaded from anywhere, and anything else is denied without asking
          tools,
          allowedTools: tools,
          disallowedTools: WRITE_TOOLS,
          permissionMode: 'dontAsk',
          mcpServers: {},
          strictMcpConfig: true,
          settingSources,
          resume: session || undefined,
          abortController,
        }),
      })) {
        if (message.type === 'assistant' && message.message && message.message.model) answeredBy = message.message.model;
        if (message.type === 'result') result = message;
      }
      if (!result) throw new Error(`claude agent "${name}": the session ended without a result`);
      if (result.is_error || result.subtype !== 'success') throw new Error(`claude agent "${name}": the session failed (${result.subtype})`);
      const u = result.usage || {};
      return {
        text: typeof result.result === 'string' ? result.result : '',
        session: result.session_id || session || null,
        model: answeredBy || model || null,
        usage: { inputTokens: u.input_tokens ?? null, outputTokens: u.output_tokens ?? null },
      };
    },
  };
}

/**
 * Codex, through the Codex SDK (`new Codex().startThread()`). It runs in the read-only sandbox, with no
 * approvals, no network and no web search, and resumes its thread between turns. A turn that changed a
 * file anyway is refused, and nothing is saved from it.
 */
function codexAgent({ name = 'codex', sdk, model, effort, codexPath, options = {} } = {}) {
  return {
    name,
    kind: 'codex',
    model: model || null,
    async reply({ prompt, session, cwd, roots = [], signal }) {
      const mod = await resolveSdk(sdk, 'codex');
      if (typeof mod.Codex !== 'function') throw new ConfigError(`codex agent "${name}": \`sdk\` has no Codex class; pass the ${SDK.codex} module`);
      const codex = new mod.Codex(clean({ codexPathOverride: codexPath }));
      const threadOptions = clean({
        ...options,
        model,
        modelReasoningEffort: effort,
        workingDirectory: cwd,
        additionalDirectories: roots.filter((r) => path.resolve(r) !== path.resolve(cwd)),
        skipGitRepoCheck: true,
        sandboxMode: 'read-only',
        approvalPolicy: 'never',
        networkAccessEnabled: false,
        webSearchMode: 'disabled',
      });
      const thread = session ? codex.resumeThread(session, threadOptions) : codex.startThread(threadOptions);
      const turn = await thread.run(prompt, { signal });
      const changed = (turn.items || []).filter((i) => i.type === 'file_change' && i.status === 'completed');
      if (changed.length) {
        const files = changed.flatMap((i) => (i.changes || []).map((c) => c.path)).join(', ');
        throw new Error(`codex agent "${name}" changed files in a read-only topic (${files}); its reply was not saved`);
      }
      const u = turn.usage || {};
      return {
        text: typeof turn.finalResponse === 'string' ? turn.finalResponse : '',
        session: thread.id || session || null,
        model: model || null,
        usage: { inputTokens: u.input_tokens ?? null, outputTokens: u.output_tokens ?? null },
      };
    },
  };
}

// on Windows, a program installed by npm is a .cmd script, and a .cmd runs only through a shell
const shimHint = (command, err) =>
  process.platform === 'win32' && (err.code === 'EINVAL' || (err.code === 'ENOENT' && !path.extname(command)))
    ? '. On Windows, a program installed by npm is a .cmd script, which needs a shell: run its JavaScript file with node instead ("command": "node", "args": ["path/to/cli.js"])'
    : '';

/** The start and the end of a program's error output, which hold the message and the last words. */
function excerpt(buffers) {
  const lines = Buffer.concat(buffers).toString('utf8').trim().split(/\r?\n/);
  return (lines.length <= 12 ? lines : [...lines.slice(0, 6), '...', ...lines.slice(-5)]).join('\n');
}

/**
 * Any program that reads the prompt on stdin and writes its reply on stdout: another agent's CLI, or a
 * script of yours. It has no session, so it gets the whole topic every turn. It is spawned without a
 * shell, in the first workspace folder, with your permissions: nothing makes it read-only.
 */
function commandAgent({ name, command, args = [], model, env } = {}) {
  if (!command) throw new ConfigError(`command agent "${name}" needs \`command\``);
  return {
    name,
    kind: 'command',
    model: model || null,
    reply({ prompt, cwd, signal }) {
      return new Promise((resolve, reject) => {
        const fail = (e) => reject(e.name === 'AbortError' ? e : new Error(`command agent "${name}": ${e.message}${shimHint(command, e)}`));
        let child;
        try {
          child = spawn(command, args, { cwd, env: env ? { ...process.env, ...env } : process.env, windowsHide: true, signal });
        } catch (e) {
          fail(e);
          return;
        }
        const out = [];
        const err = [];
        child.stdout.on('data', (d) => out.push(d));
        child.stderr.on('data', (d) => err.push(d));
        child.on('error', fail);
        child.on('close', (code) => {
          if (code !== 0) {
            const said = excerpt(err);
            reject(new Error(`command agent "${name}" exited with ${code}${said ? `: ${said}` : ''}`));
            return;
          }
          resolve({ text: Buffer.concat(out).toString('utf8'), session: null, model: model || null, usage: null });
        });
        child.stdin.on('error', () => {}); // a program that exits without reading its input
        child.stdin.end(prompt);
      });
    },
  };
}

/** An agent from your own function: `fn({ prompt, session, cwd, roots, signal })` returns the text, or `{ text, session, model, usage }`. */
function functionAgent(name, fn, { model = null } = {}) {
  if (typeof fn !== 'function') throw new ConfigError(`agents.fn("${name}") needs a function`);
  return {
    name,
    kind: 'function',
    model,
    async reply(ctx) {
      const r = await fn(ctx);
      if (typeof r === 'string') return { text: r, session: null, model, usage: null };
      return { text: r && typeof r.text === 'string' ? r.text : '', session: (r && r.session) || null, model: (r && r.model) || model, usage: (r && r.usage) || null };
    },
  };
}

/** The agent that runs the show: the runner never calls it, it posts its own messages. */
function hostAgent(name, { model = null } = {}) {
  return { name, kind: 'host', model };
}

const loaded = new Map();

/**
 * Imports the package `name` as installed for a project in one of `dirs` (searched upward from each),
 * so the CLI uses the SDK version your project pinned, not one of its own.
 */
function importInstalled(name, dirs) {
  for (const start of dirs) {
    let dir = path.resolve(start);
    for (;;) {
      const pkgDir = path.join(dir, 'node_modules', ...name.split('/'));
      const pkgFile = path.join(pkgDir, 'package.json');
      if (fs.existsSync(pkgFile)) {
        if (!loaded.has(pkgFile)) {
          const pkg = JSON.parse(fs.readFileSync(pkgFile, 'utf8'));
          const root = pkg.exports && (typeof pkg.exports === 'string' || pkg.exports.import || pkg.exports.default || pkg.exports.require ? pkg.exports : pkg.exports['.']);
          const pick = (e) => (typeof e === 'string' ? e : e && (pick(e.import) || pick(e.default) || pick(e.node) || pick(e.require)));
          const entry = pick(root) || pkg.module || pkg.main || 'index.js';
          loaded.set(pkgFile, import(pathToFileURL(path.join(pkgDir, entry)).href));
        }
        return loaded.get(pkgFile);
      }
      const up = path.dirname(dir);
      if (up === dir) break;
      dir = up;
    }
  }
  return Promise.reject(new ConfigError(`${name} is not installed: run "npm install ${name}" in your project (searched from ${dirs.join(', ')})`));
}

/**
 * The agents of a configuration, by name. SDKs load on the first reply, from the folders of the
 * configuration files and the current folder; `sdks` ({ claude, codex }) passes modules instead.
 */
function createAgents(config, { sdks = {}, cwd = process.cwd() } = {}) {
  const dirs = [...new Set([...config.files.map((f) => path.dirname(f)), cwd])];
  const sdkFor = (kind) => sdks[kind] || (() => importInstalled(SDK[kind], dirs));
  const out = {};
  for (const a of config.agents) {
    if (a.kind === 'host') out[a.name] = hostAgent(a.name, { model: a.model });
    else if (a.kind === 'claude') out[a.name] = claudeAgent({ name: a.name, sdk: sdkFor('claude'), model: a.model, effort: a.effort, tools: a.tools, settingSources: a.settingSources });
    else if (a.kind === 'codex') out[a.name] = codexAgent({ name: a.name, sdk: sdkFor('codex'), model: a.model, effort: a.effort, codexPath: a.codexPath });
    else if (a.kind === 'command') out[a.name] = commandAgent({ name: a.name, command: a.command, args: a.args, model: a.model });
  }
  return out;
}

module.exports = {
  READ_TOOLS,
  SDK,
  agents: { claude: claudeAgent, codex: codexAgent, command: commandAgent, fn: functionAgent, host: hostAgent },
  createAgents,
  importInstalled,
};
