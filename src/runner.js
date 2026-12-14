'use strict';
// Whose turn it is, and one turn: check the citations nobody checked yet, build the prompt, call the
// agent, save its reply as the next message and check that one. `spar` runs turns until the topic
// reaches an accord, is capped, waits on the human, or comes to a host's turn.

const path = require('node:path');
const { ConfigError } = require('./util');
const { checkCitations } = require('./citations');
const { buildPrompt } = require('./prompt');
const topic = require('./topic');

/** The agent that speaks next: the one after the last agent that spoke, in the order of `agents`. */
function nextAgent(config, messages) {
  const names = config.agents.map((a) => a.name);
  for (let i = messages.length - 1; i >= 0; i--) {
    const at = names.indexOf(messages[i].speaker);
    if (at >= 0) return config.agents[(at + 1) % names.length];
  }
  return config.agents[0];
}

/** How many times `name` spoke since the human's last message. */
function roundsSinceHuman(config, messages, name) {
  let count = 0;
  for (let i = messages.length - 1; i >= 0; i--) {
    if (messages[i].speaker === config.human) break;
    if (messages[i].speaker === name) count++;
  }
  return count;
}

/**
 * Whether the accord in `messages[i]` closes the topic: it is an agent's, and every agent has spoken since
 * the human last wrote. An agent cannot close a topic alone, by accepting the human's brief or its own
 * proposal before anyone else has read it.
 */
function accordStands(config, messages, i) {
  const m = messages[i];
  if (!m || !m.accord || m.speaker === config.human) return false;
  const spoke = new Set();
  for (let j = i; j >= 0 && messages[j].speaker !== config.human; j--) spoke.add(messages[j].speaker);
  return config.agents.every((a) => spoke.has(a.name));
}

const sameWorkspace = (check, config) => Array.isArray(check.workspace) && check.workspace.join('\n') === config.workspace.join('\n');

/** The saved check of a message, or none when there is none yet or it was made against another workspace. */
function savedCheck(dir, config, file) {
  const check = topic.readCheck(dir, file);
  return check && sameWorkspace(check, config) ? check : null;
}

/**
 * Where the topic stands. `state` is `empty`, `open` (an agent's turn), `accord` (the last message
 * accepts the proposal, and every agent has spoken since the human last wrote), `questions` (the last
 * message asks the human, and `stopOnQuestions` is on) or `capped` (the next agent used its rounds since
 * the human last wrote). It writes nothing: a message without a saved check is checked here and not saved,
 * unless `check` is false, which reports only the saved checks.
 */
function topicStatus(dir, config, { check = true } = {}) {
  const messages = topic.readMessages(dir, config);
  const known = new Set([...config.agents.map((a) => a.name), config.human]);
  const strangers = [...new Set(messages.map((m) => m.speaker).filter((s) => !known.has(s)))];
  const last = messages[messages.length - 1] || null;
  const next = nextAgent(config, messages);
  const used = roundsSinceHuman(config, messages, next.name);
  const byAgent = last && last.speaker !== config.human;
  let state = 'open';
  if (!messages.length) state = 'empty';
  else if (byAgent && accordStands(config, messages, messages.length - 1)) state = 'accord';
  else if (byAgent && last.questions && config.stopOnQuestions) state = 'questions';
  else if (used >= config.maxRounds) state = 'capped';
  const rounds = Object.fromEntries(config.agents.map((a) => [a.name, messages.filter((m) => m.speaker === a.name).length]));
  const broken = [];
  for (const m of messages) {
    const found = savedCheck(dir, config, m.file) || (check ? checkCitations(m.text, config.workspace) : null);
    if (found && found.broken.length) broken.push({ file: m.file, broken: found.broken });
  }
  return {
    dir,
    state,
    messages: messages.map(({ text, ...m }) => ({ ...m, chars: text.length })),
    last: last && { file: last.file, speaker: last.speaker, done: last.done, accord: last.accord, questions: last.questions },
    next: { name: next.name, kind: next.kind, round: used + 1, maxRounds: config.maxRounds },
    rounds,
    strangers,
    broken,
  };
}

/**
 * Checks the citations of every message that has no check yet (or one made against another workspace),
 * saves them, and returns all checks by file.
 */
function checkAll(dir, config, messages) {
  const checks = {};
  for (const m of messages) {
    let check = savedCheck(dir, config, m.file);
    if (!check) {
      const r = checkCitations(m.text, config.workspace);
      check = { file: m.file, checked: r.checked, broken: r.broken, unverified: r.unverified, workspace: config.workspace, at: new Date().toISOString() };
      topic.saveCheck(dir, m.file, check);
    }
    checks[m.file] = check;
  }
  return checks;
}

const REFUSALS = {
  accord: 'the topic reached an accord; a message from the human reopens it',
  questions: 'the last message asks the human; their answer comes first',
  capped: 'the next agent used its rounds; the human decides, or reopens the topic with a message',
};

/**
 * One turn. Returns `{ ok: true, file, agent, accord, done, questions, broken, ... }` when a reply was saved,
 * or `{ ok: false, reason, state }` when it is nobody's turn to be called (an accord, questions for the
 * human, the cap, a host's turn, or `agent` is not the one whose turn it is). An agent that fails throws,
 * and nothing is written.
 */
async function runTurn(dir, { config, agents, agent: wanted, signal } = {}) {
  if (!config) throw new ConfigError('runTurn needs `config` (loadConfig)');
  if (!agents) throw new ConfigError('runTurn needs `agents` (createAgents)');
  dir = path.resolve(dir);
  const status = topicStatus(dir, config);
  if (status.strangers.length) {
    throw new ConfigError(`${dir}: messages from ${status.strangers.join(', ')}, who are neither an agent nor the human in sparring.json`);
  }
  if (REFUSALS[status.state]) return { ok: false, state: status.state, reason: REFUSALS[status.state] };
  const next = config.agents.find((a) => a.name === status.next.name);
  if (wanted && wanted !== next.name) {
    if (!config.agents.some((a) => a.name === wanted)) throw new ConfigError(`no agent "${wanted}" in sparring.json`);
    return { ok: false, state: status.state, reason: `it is ${next.name}'s turn, not ${wanted}'s` };
  }
  if (next.kind === 'host') return { ok: false, state: 'host', host: next.name, reason: `it is ${next.name}'s turn: the host posts its own message` };
  const impl = agents[next.name];
  if (!impl || typeof impl.reply !== 'function') throw new ConfigError(`no agent implementation for "${next.name}"`);

  const messages = topic.readMessages(dir, config);
  const checks = checkAll(dir, config, messages);
  const sessions = topic.readSessions(dir);
  const session = sessions[next.name] || null;
  const number = messages.length ? messages[messages.length - 1].n + 1 : 1;
  const prompt = buildPrompt({ config, dir, agent: next, messages, fresh: !session, checks, number, round: status.next.round });

  const started = Date.now();
  let reply;
  try {
    reply = await impl.reply({ prompt, session, cwd: config.workspace[0], roots: config.workspace, signal });
  } catch (err) {
    // a session that cannot be resumed (another machine, an expired one) would fail every turn: drop it,
    // so the next turn starts fresh with the whole topic
    if (session && !(signal && signal.aborted)) {
      topic.saveSession(dir, next.name, null);
      if (err instanceof Error) err.message += ` (${next.name} was resuming a session; it was dropped, and the next turn starts a new one)`;
    }
    throw err;
  }
  const ms = Date.now() - started;
  const text = reply && typeof reply.text === 'string' ? reply.text.trim() : '';
  if (reply && reply.session) topic.saveSession(dir, next.name, reply.session);
  if (!text) throw new Error(`${next.name} answered with an empty reply; nothing was saved`);

  let saved;
  try {
    saved = topic.writeMessage(dir, next.name, text, { expect: number });
  } catch (err) {
    if (err.code !== 'EEXIST') throw err;
    const kept = topic.saveUnsent(dir, next.name, text);
    throw new Error(`someone wrote to the topic during ${next.name}'s turn, so its reply did not see that message; the reply was kept in ${kept} and not posted (run the turn again)`);
  }
  const fresh = topic.readMessages(dir, config).find((m) => m.file === saved.file);
  const check = checkAll(dir, config, [fresh])[saved.file];
  return {
    ok: true,
    file: saved.file,
    path: saved.path,
    agent: next.name,
    done: fresh.done,
    accord: fresh.accord,
    questions: fresh.questions,
    citations: check.checked,
    broken: check.broken,
    model: (reply && reply.model) || null,
    usage: (reply && reply.usage) || null,
    ms,
    resumed: Boolean(session),
  };
}

/**
 * Turns until the topic stops: an accord, questions for the human, the cap, a host's turn, or `maxTurns`
 * (default: as many as the cap allows). `onTurn` sees each turn's result. Returns the turns and the status.
 */
async function spar(dir, { config, agents, maxTurns = Infinity, signal, onTurn } = {}) {
  const turns = [];
  let stop = null;
  while (turns.length < maxTurns) {
    if (signal && signal.aborted) throw signal.reason || new Error('aborted');
    const r = await runTurn(dir, { config, agents, signal });
    if (!r.ok) {
      stop = r;
      break;
    }
    turns.push(r);
    if (onTurn) onTurn(r);
  }
  return { turns, stop, status: topicStatus(path.resolve(dir), config) };
}

/**
 * Posts a message written outside the runner: by the human, at any time, or by a host agent, on its
 * turn. Returns `{ ok: true, file }`, or `{ ok: false, reason }` when it is not that host's turn. Its
 * citations are checked at once, so the poster sees what is broken before the next agent does.
 */
function post(dir, { config, as, text } = {}) {
  if (!config) throw new ConfigError('post needs `config` (loadConfig)');
  dir = path.resolve(dir);
  const body = String(text || '').trim();
  if (!body) throw new ConfigError('the message is empty');
  if (as !== config.human) {
    const agent = config.agents.find((a) => a.name === as);
    if (!agent) throw new ConfigError(`"${as}" is neither the human (${config.human}) nor an agent in sparring.json`);
    if (agent.kind !== 'host') throw new ConfigError(`"${as}" is a ${agent.kind} agent: the runner calls it ("ai-sparring turn"); only the human and a host post`);
    const status = topicStatus(dir, config);
    if (status.next.name !== as) return { ok: false, state: status.state, reason: `it is ${status.next.name}'s turn, not ${as}'s` };
    if (REFUSALS[status.state]) return { ok: false, state: status.state, reason: REFUSALS[status.state] };
  }
  const saved = topic.writeMessage(dir, as, body);
  const message = topic.readMessages(dir, config).find((m) => m.file === saved.file);
  const check = checkAll(dir, config, [message])[saved.file];
  return { ok: true, file: saved.file, path: saved.path, done: message.done, accord: message.accord, citations: check.checked, broken: check.broken };
}

module.exports = { nextAgent, roundsSinceHuman, accordStands, topicStatus, runTurn, spar, post, checkAll };
