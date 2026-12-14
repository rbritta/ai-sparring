'use strict';
// The ai-sparring command. Exit codes: 0 done; 1 an agent or a check failed; 2 a usage or configuration
// error; 3 nothing to do now (not that agent's turn, an accord, the cap, questions for the human, or a
// host's turn: `turn` called nobody, `spar` ran no turn), so a script or a skill can tell "wait" from
// "broken".

const fs = require('node:fs');
const path = require('node:path');
const { ConfigError, closest, writeNew } = require('./util');
const { loadConfig, template, CONFIG_FILE } = require('./config');
const { createAgents } = require('./agents');
const { runTurn, spar, post, topicStatus } = require('./runner');
const { checkCitations } = require('./citations');
const { readMessages } = require('./topic');
const { renderProtocol } = require('./protocol');
const { folderStats } = require('./stats');

const VERSION = require('../package.json').version;
const EXIT = { ok: 0, failed: 1, usage: 2, wait: 3 };

const COMMANDS = {
  init: { args: ['folder?'], options: {}, noConfig: true, about: 'Write a sparring.json to start from in a folder (default: the current one)' },
  new: { args: ['topic'], options: { brief: 'string' }, about: 'Create a topic folder; --brief <file> posts it as the human\'s first message ("-" reads stdin)' },
  post: { args: ['topic'], options: { as: 'string', file: 'string' }, about: 'Post a message as the human or the host: --as <name>, the text from --file <file> or stdin' },
  turn: { args: ['topic'], options: { agent: 'string' }, about: 'Call the agent whose turn it is, once (--agent <name> refuses if it is someone else\'s)' },
  spar: { args: ['topic'], options: { 'max-turns': 'number' }, about: 'Call the agents in turn until an accord, the cap, questions for the human or a host\'s turn' },
  status: { args: ['topic'], options: { json: 'boolean' }, about: 'Where the topic stands: whose turn, rounds, accord, broken citations' },
  check: { args: ['topic'], options: { file: 'string', json: 'boolean' }, about: 'Check the citations of every message, or of --file <message>; fails when one is broken' },
  stats: { args: ['folder'], options: { citations: 'boolean', json: 'boolean' }, about: 'Numbers over a folder of topics: accords, rounds, accords after one round' },
  protocol: { args: ['topic'], options: {}, about: 'Print the rules as the topic\'s agents read them' },
};
const GLOBAL = { config: 'string', help: 'boolean', version: 'boolean' };

const argsText = (c) => c.args.map((a) => (a.endsWith('?') ? `[${a.slice(0, -1)}]` : `<${a}>`)).join(' ');
const optionText = ([key, type]) => (type === 'boolean' ? `--${key}` : `--${key} <${type === 'number' ? 'n' : 'value'}>`);

/** The help: every command, or one command with its options. */
function usage(name) {
  const exits = [
    'Exit codes: 0 done; 1 an agent or a check failed; 2 a usage or configuration error;',
    '3 nothing to do now: not that agent\'s turn, an accord, the cap, questions for the human, a host\'s turn.',
  ];
  if (name) {
    const c = COMMANDS[name];
    const options = Object.entries(c.options).map(optionText);
    if (!c.noConfig) options.push('--config <file>');
    return [`Usage: ai-sparring ${name} ${argsText(c)}`, '', c.about, '', `Options: ${[...options, '--help'].join(', ')}`, '', ...exits].join('\n');
  }
  const lines = ['Usage: ai-sparring <command> [options]', '', 'Commands:'];
  for (const [cmd, c] of Object.entries(COMMANDS)) lines.push(`  ${`${cmd} ${argsText(c)}`.padEnd(20)} ${c.about}`);
  lines.push(
    '',
    'Every command but init takes --config <file> (a sparring.json to use instead of the one next to the topic).',
    '`ai-sparring <command> --help` lists its options. --version prints the version.',
    '',
    ...exits,
  );
  return lines.join('\n');
}

/** Parses `argv` for `command`: positional arguments and the options it knows. Anything else is a ConfigError. */
function parse(argv) {
  const [name, ...rest] = argv;
  if (!name || name === '--help' || name === '-h') return { help: true };
  if (name === '--version' || name === '-v') return { version: true };
  const command = COMMANDS[name];
  if (!command) {
    const near = closest(name, Object.keys(COMMANDS));
    throw new ConfigError(`unknown command "${name}"${near ? ` (did you mean "${near}"?)` : ''}; run ai-sparring --help`);
  }
  const known = { ...command.options, ...GLOBAL };
  if (command.noConfig) delete known.config;
  const opts = {};
  const args = [];
  for (let i = 0; i < rest.length; i++) {
    const token = rest[i];
    if (token === '-h') {
      opts.help = true;
      continue;
    }
    if (!token.startsWith('--') || token === '-') {
      args.push(token);
      continue;
    }
    const eq = token.indexOf('=');
    const key = token.slice(2, eq < 0 ? undefined : eq);
    if (!(key in known)) {
      const near = closest(key, Object.keys(known));
      throw new ConfigError(`${name}: unknown option --${key}${near ? ` (did you mean --${near}?)` : ''}`);
    }
    if (key in opts) throw new ConfigError(`${name}: --${key} given twice`);
    if (known[key] === 'boolean') {
      if (eq >= 0) throw new ConfigError(`${name}: --${key} is a switch and takes no value`);
      opts[key] = true;
      continue;
    }
    const value = eq >= 0 ? token.slice(eq + 1) : rest[++i];
    if (value === undefined || (eq < 0 && value.startsWith('--'))) throw new ConfigError(`${name}: --${key} needs a value`);
    if (known[key] === 'number') {
      const n = Number(value);
      if (!Number.isInteger(n) || n < 1) throw new ConfigError(`${name}: --${key} must be a whole number of 1 or more`);
      opts[key] = n;
    } else opts[key] = value;
  }
  if (opts.help || opts.version) return { help: opts.help, version: opts.version, command: name };
  const required = command.args.filter((a) => !a.endsWith('?')).length;
  if (args.length < required) throw new ConfigError(`${name} needs <${command.args[args.length].replace('?', '')}>; run ai-sparring --help`);
  if (args.length > command.args.length) throw new ConfigError(`${name}: unexpected argument "${args[command.args.length]}"`);
  return { command: name, args, opts };
}

function readInput(file, io) {
  if (!file || file === '-') return io.stdin();
  if (!fs.existsSync(file)) throw new ConfigError(`no file ${file}`);
  return fs.readFileSync(file, 'utf8');
}

const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
const brokenText = (broken) => broken.map((b) => `    ${b.raw} (line ${b.line}): ${b.status}, ${b.detail}`).join('\n');

const tokens = (u) => (u && (u.inputTokens !== null || u.outputTokens !== null) ? `${u.inputTokens ?? '?'} tokens in, ${u.outputTokens ?? '?'} out` : '');

function turnLine(r) {
  const seconds = r.ms !== undefined ? ` in ${Math.round(r.ms / 1000)}s` : '';
  const spent = [r.model, tokens(r.usage)].filter(Boolean).join(', ');
  const parts = [`${r.agent} wrote ${r.file}${seconds}${spent ? ` (${spent})` : ''}`, plural(r.citations, 'citation')];
  if (r.broken.length) parts.push(`${r.broken.length} broken`);
  let line = parts.join(', ');
  if (r.accord) line += ': ACCORD';
  else if (r.questions) line += ': questions for the human';
  if (!r.done) line += ' (no done marker at the end: the reply may be cut off)';
  if (r.broken.length) line += `\n${brokenText(r.broken)}`;
  return line;
}

function statusText(s, config) {
  const lines = [`${path.basename(s.dir)}: ${s.state}`];
  const counts = Object.entries(s.rounds).map(([n, c]) => `${n} ${c}`).join(', ');
  const human = s.messages.filter((m) => m.speaker === config.human).length;
  lines.push(`  messages: ${s.messages.length} (${counts}, ${config.human} ${human})`);
  if (s.last) {
    const byAgent = s.last.speaker !== config.human;
    const accord = !s.last.accord || !byAgent ? '' : s.state === 'accord' ? ', ACCORD' : ', ACCORD (it stands once every agent has answered)';
    lines.push(`  last: ${s.last.file}${accord}${s.last.questions ? ', questions for the human' : ''}${s.last.done || !byAgent ? '' : ', no done marker'}`);
  }
  if (s.state === 'open' || s.state === 'empty') lines.push(`  next: ${s.next.name}${s.next.kind === 'host' ? ' (host: posts its own message)' : ''}, reply ${s.next.round} of ${s.next.maxRounds}`);
  if (s.state === 'capped') {
    lines.push('  each side\'s last message:');
    for (const a of config.agents) {
      const own = s.messages.filter((m) => m.speaker === a.name);
      if (own.length) lines.push(`    ${a.name}: ${path.join(s.dir, own[own.length - 1].file)}`);
    }
  }
  if (s.strangers.length) lines.push(`  messages from ${s.strangers.join(', ')}, who are not in sparring.json`);
  for (const b of s.broken) lines.push(`  broken citations in ${b.file}:\n${brokenText(b.broken)}`);
  return lines.join('\n');
}

const pct = (a, b) => (b ? ` (${Math.round((100 * a) / b)}%)` : '');

function statsText(r) {
  const t = r.totals;
  const lines = [
    `${plural(t.topics, 'topic')} in ${r.root}`,
    `  reached an accord: ${t.accords}${pct(t.accords, t.topics)}; after one round: ${t.firstRoundAccords}${pct(t.firstRoundAccords, t.accords)} of them`,
    `  rounds: ${t.meanRounds === null ? '-' : t.meanRounds.toFixed(1)} on average, ${t.maxRounds === null ? '-' : t.maxRounds} at most; to the first accord: ${t.meanRoundsToAccord === null ? '-' : t.meanRoundsToAccord.toFixed(1)} on average`,
    `  the human wrote in ${plural(t.topicsWithHuman, 'topic')}`,
    `  state now: ${Object.entries(t.byState).map(([k, v]) => `${k} ${v}`).join(', ') || '-'}`,
  ];
  if (t.citations !== undefined) lines.push(`  citations: ${t.citations}, broken: ${t.brokenCitations}${pct(t.brokenCitations, t.citations)}`);
  return lines.join('\n');
}

/** Runs the CLI. `io` carries stdout/stderr writers, stdin, and `sdks` for tests. Resolves to the exit code. */
async function main(argv, io = {}) {
  const out = io.out || ((s) => process.stdout.write(`${s}\n`));
  const err = io.err || ((s) => process.stderr.write(`${s}\n`));
  const stdin = io.stdin || (() => fs.readFileSync(0, 'utf8'));
  try {
    const p = parse(argv);
    if (p.version) {
      out(VERSION);
      return EXIT.ok;
    }
    if (p.help) {
      out(usage(p.command));
      return EXIT.ok;
    }
    const { command, args, opts } = p;
    const configOf = (dir) => loadConfig(dir, { file: opts.config });

    if (command === 'init') {
      const folder = path.resolve(args[0] || '.');
      const file = path.join(folder, CONFIG_FILE);
      try {
        writeNew(file, `${JSON.stringify(template(), null, 2)}\n`);
      } catch (e) {
        if (e.code === 'EEXIST') throw new ConfigError(`${file} exists; edit it instead`);
        throw e;
      }
      out(`wrote ${file}: two agents, Claude and Codex, read-only on the folder above it.\nNext: write your question in brief.md, then: npx ai-sparring new ${path.join(path.relative(process.cwd(), folder) || '.', 'my-topic')} --brief brief.md`);
      return EXIT.ok;
    }

    const dir = path.resolve(args[0]);
    if (command === 'new') {
      // a folder that holds only its own sparring.json, the topic's overrides, is a topic not started yet
      if (fs.existsSync(dir) && fs.readdirSync(dir).some((f) => f !== CONFIG_FILE)) throw new ConfigError(`${dir} exists and is not empty`);
      const config = configOf(dir);
      const brief = opts.brief === undefined ? null : readInput(opts.brief, { stdin });
      fs.mkdirSync(dir, { recursive: true });
      if (brief === null) {
        const first = config.agents[0];
        out(`created ${dir}; ${first.name} opens (ai-sparring ${first.kind === 'host' ? `post ${args[0]} --as ${first.name}` : `turn ${args[0]}`})`);
        return EXIT.ok;
      }
      const r = post(dir, { config, as: config.human, text: brief });
      out(`created ${dir} with ${r.file}; next: ${config.agents[0].name}`);
      return EXIT.ok;
    }
    if (command === 'post') {
      if (!opts.as) throw new ConfigError('post needs --as <name>: the human or a host agent');
      const config = configOf(dir);
      const r = post(dir, { config, as: opts.as, text: readInput(opts.file, { stdin }) });
      if (!r.ok) {
        err(`not posted: ${r.reason}`);
        return EXIT.wait;
      }
      out(`posted ${r.file}, ${plural(r.citations, 'citation')}${r.broken.length ? `, ${r.broken.length} broken:\n${brokenText(r.broken)}` : ''}`);
      return EXIT.ok;
    }
    if (command === 'turn' || command === 'spar') {
      const config = configOf(dir);
      const agents = createAgents(config, { sdks: io.sdks });
      if (command === 'turn') {
        const r = await runTurn(dir, { config, agents, agent: opts.agent });
        if (!r.ok) {
          err(`no turn: ${r.reason}`);
          return EXIT.wait;
        }
        out(turnLine(r));
        return EXIT.ok;
      }
      const r = await spar(dir, { config, agents, maxTurns: opts['max-turns'], onTurn: (t) => out(turnLine(t)) });
      out(`stopped: ${r.stop ? r.stop.reason : `after ${plural(r.turns.length, 'turn')} (--max-turns)`}`);
      return r.turns.length ? EXIT.ok : EXIT.wait;
    }
    if (command === 'status') {
      const config = configOf(dir);
      const s = topicStatus(dir, config);
      out(opts.json ? JSON.stringify(s, null, 2) : statusText(s, config));
      return EXIT.ok;
    }
    if (command === 'check') {
      const config = configOf(dir);
      let messages = readMessages(dir, config);
      if (opts.file) {
        messages = messages.filter((m) => m.file === opts.file || m.file === path.basename(opts.file));
        if (!messages.length) throw new ConfigError(`no message ${opts.file} in ${dir}`);
      }
      const results = messages.map((m) => ({ file: m.file, ...checkCitations(m.text, config.workspace) }));
      const broken = results.reduce((s, r) => s + r.broken.length, 0);
      if (opts.json) out(JSON.stringify(results, null, 2));
      else {
        for (const r of results) {
          out(`${r.file}: ${plural(r.checked, 'citation')}${r.broken.length ? `, ${r.broken.length} broken` : ''}${r.unverified.length ? `, ${r.unverified.length} not verified` : ''}`);
          if (r.broken.length) out(brokenText(r.broken));
        }
      }
      return broken ? EXIT.failed : EXIT.ok;
    }
    if (command === 'stats') {
      if (!fs.existsSync(dir) || !fs.statSync(dir).isDirectory()) throw new ConfigError(`no folder ${dir}`);
      const fixed = opts.config ? loadConfig(dir, { file: opts.config }) : null;
      const r = folderStats(dir, fixed || ((topicDir) => loadConfig(topicDir)), { citations: opts.citations });
      out(opts.json ? JSON.stringify(r, null, 2) : statsText(r));
      return EXIT.ok;
    }
    if (command === 'protocol') {
      out(renderProtocol(configOf(dir)));
      return EXIT.ok;
    }
    throw new ConfigError(`unhandled command ${command}`);
  } catch (e) {
    if (e instanceof ConfigError) {
      err(`ai-sparring: ${e.message}`);
      return EXIT.usage;
    }
    err(`ai-sparring: ${e.message}`);
    return EXIT.failed;
  }
}

module.exports = { main, parse, usage, EXIT };
