'use strict';
// sparring.json: who takes part, in which language, how many rounds, and which folders the agents may
// read. A topic reads the file in its parent folder (shared by every topic there) and then its own, which
// overrides it; agents merge by name, so a topic can change one agent's model and keep the rest.

const fs = require('node:fs');
const path = require('node:path');
const { ConfigError, readJson, refuseUnknownKeys } = require('./util');
const { DEFAULT_MARKERS } = require('./markers');

const CONFIG_FILE = 'sparring.json';
const NAME = /^[a-z][a-z0-9_-]{0,39}$/;
const KINDS = ['claude', 'codex', 'command', 'host'];
const TOP_KEYS = ['$schema', 'agents', 'human', 'language', 'maxRounds', 'workspace', 'markers', 'questions', 'rules', 'stopOnQuestions'];
const AGENT_KEYS = {
  claude: ['name', 'kind', 'model', 'effort', 'tools', 'settingSources'],
  codex: ['name', 'kind', 'model', 'effort', 'codexPath'],
  command: ['name', 'kind', 'command', 'args', 'model'],
  host: ['name', 'kind', 'model'],
};
// the only tools a Claude agent may have: they read the workspace, and nothing else
const READ_TOOLS = ['Read', 'Grep', 'Glob'];
// tools that change a file, run a program or reach the network, denied by name too, in case settings allow them
const WRITE_TOOLS = ['Write', 'Edit', 'MultiEdit', 'NotebookEdit', 'Bash', 'PowerShell', 'WebFetch', 'WebSearch', 'Agent', 'Task'];
const DEFAULTS = { human: 'human', language: 'English', maxRounds: 6, stopOnQuestions: true };

const isStringList = (v) => Array.isArray(v) && v.every((x) => typeof x === 'string' && x.trim());

function checkAgent(agent, where) {
  if (!agent || typeof agent !== 'object' || Array.isArray(agent)) throw new ConfigError(`${where}: an agent must be an object`);
  if (typeof agent.name !== 'string' || !NAME.test(agent.name)) {
    throw new ConfigError(`${where}: agent name ${JSON.stringify(agent.name)} must be lowercase letters, digits, "-" or "_", starting with a letter`);
  }
}

function checkKind(agent, where) {
  if (!KINDS.includes(agent.kind)) throw new ConfigError(`${where}: agent "${agent.name}" has kind ${JSON.stringify(agent.kind)}; use one of ${KINDS.join(', ')}`);
  refuseUnknownKeys(agent, AGENT_KEYS[agent.kind], `${where}: agent "${agent.name}" (${agent.kind})`);
  for (const key of ['model', 'effort', 'codexPath', 'command']) {
    if (agent[key] !== undefined && (typeof agent[key] !== 'string' || !agent[key].trim())) {
      throw new ConfigError(`${where}: agent "${agent.name}": ${key} must be a non-empty string`);
    }
  }
  if (agent.kind === 'command' && !agent.command) throw new ConfigError(`${where}: agent "${agent.name}" (command) needs "command"`);
  if (agent.args !== undefined && !isStringList(agent.args) && !(Array.isArray(agent.args) && agent.args.length === 0)) {
    throw new ConfigError(`${where}: agent "${agent.name}": args must be a list of strings`);
  }
  if (agent.settingSources !== undefined && !(Array.isArray(agent.settingSources) && agent.settingSources.every((s) => ['user', 'project', 'local'].includes(s)))) {
    throw new ConfigError(`${where}: agent "${agent.name}": settingSources is a list of "user", "project" and "local"`);
  }
  if (agent.tools !== undefined) {
    if (!isStringList(agent.tools)) throw new ConfigError(`${where}: agent "${agent.name}": tools must be a list of tool names`);
    const other = agent.tools.find((t) => !READ_TOOLS.includes(t));
    if (other) throw new ConfigError(`${where}: agent "${agent.name}": "${other}" is not one of the reading tools (${READ_TOOLS.join(', ')}); agents in a topic only read`);
  }
}

/** Reads and checks one sparring.json, with its paths resolved against its folder. */
function readFile(file) {
  const raw = readJson(file, null);
  if (raw === null) throw new ConfigError(`no ${CONFIG_FILE} at ${file}`);
  if (typeof raw !== 'object' || Array.isArray(raw)) throw new ConfigError(`${file}: must hold a JSON object`);
  refuseUnknownKeys(raw, TOP_KEYS, file);
  const dir = path.dirname(file);
  const out = { ...raw };
  delete out.$schema;
  if (raw.agents !== undefined) {
    if (!Array.isArray(raw.agents)) throw new ConfigError(`${file}: agents must be a list`);
    raw.agents.forEach((a) => checkAgent(a, file));
    const names = raw.agents.map((a) => a.name);
    const twice = names.find((n, i) => names.indexOf(n) !== i);
    if (twice) throw new ConfigError(`${file}: two agents are named "${twice}"`);
    out.agents = raw.agents.map((a) => ({ ...a }));
  }
  if (raw.human !== undefined && (typeof raw.human !== 'string' || !NAME.test(raw.human))) {
    throw new ConfigError(`${file}: human ${JSON.stringify(raw.human)} must be lowercase letters, digits, "-" or "_", starting with a letter (it names their message files)`);
  }
  if (raw.language !== undefined && (typeof raw.language !== 'string' || !raw.language.trim())) throw new ConfigError(`${file}: language must be a non-empty string`);
  if (raw.maxRounds !== undefined && !(Number.isInteger(raw.maxRounds) && raw.maxRounds >= 1 && raw.maxRounds <= 100)) {
    throw new ConfigError(`${file}: maxRounds must be a whole number from 1 to 100`);
  }
  if (raw.stopOnQuestions !== undefined && typeof raw.stopOnQuestions !== 'boolean') throw new ConfigError(`${file}: stopOnQuestions must be true or false`);
  if (raw.workspace !== undefined) {
    const list = typeof raw.workspace === 'string' ? [raw.workspace] : raw.workspace;
    if (!isStringList(list) || !list.length) throw new ConfigError(`${file}: workspace is a folder or a list of folders`);
    out.workspace = list.map((p) => path.resolve(dir, p));
    const gone = out.workspace.find((p) => !fs.existsSync(p) || !fs.statSync(p).isDirectory());
    if (gone) throw new ConfigError(`${file}: the workspace folder ${gone} does not exist`);
  }
  if (raw.markers !== undefined) {
    if (!raw.markers || typeof raw.markers !== 'object' || Array.isArray(raw.markers)) throw new ConfigError(`${file}: markers must be an object`);
    refuseUnknownKeys(raw.markers, ['done', 'accord'], `${file}: markers`);
    for (const k of ['done', 'accord']) {
      if (raw.markers[k] !== undefined && !isStringList(raw.markers[k])) throw new ConfigError(`${file}: markers.${k} must be a list of words`);
    }
  }
  if (raw.questions !== undefined && !isStringList(raw.questions)) throw new ConfigError(`${file}: questions must be a list of heading prefixes`);
  if (raw.rules !== undefined) {
    if (typeof raw.rules !== 'string' || !raw.rules.trim()) throw new ConfigError(`${file}: rules is the path of a Markdown file`);
    const rulesFile = path.resolve(dir, raw.rules);
    if (!fs.existsSync(rulesFile)) throw new ConfigError(`${file}: the rules file ${rulesFile} does not exist`);
    out.rules = { file: rulesFile, text: fs.readFileSync(rulesFile, 'utf8').trim() };
  }
  out.dir = dir;
  return out;
}

function mergeAgents(base, over) {
  const merged = base.map((a) => ({ ...a }));
  for (const a of over) {
    const i = merged.findIndex((m) => m.name === a.name);
    if (i < 0) merged.push({ ...a });
    else merged[i] = { ...merged[i], ...a };
  }
  return merged;
}

/** The label the protocol uses for the human: a name, capitalized, or "the human". */
const humanLabel = (name) => (name === 'human' ? 'the human' : name.charAt(0).toUpperCase() + name.slice(1));

/**
 * The configuration for the topic in `topicDir`: its parent's sparring.json, then its own. With `file`,
 * that file alone. Throws a ConfigError when there is none, or when anything in it is wrong.
 */
function loadConfig(topicDir, { file } = {}) {
  const dir = path.resolve(topicDir);
  const files = file
    ? [path.resolve(file)]
    : [path.join(path.dirname(dir), CONFIG_FILE), path.join(dir, CONFIG_FILE)].filter((f) => fs.existsSync(f));
  if (!files.length) throw new ConfigError(`no ${CONFIG_FILE} in ${dir} or its parent folder (run "ai-sparring init" there)`);
  const layers = files.map(readFile);
  const merged = { agents: [] };
  for (const layer of layers) {
    for (const [k, v] of Object.entries(layer)) {
      if (k === 'agents') merged.agents = mergeAgents(merged.agents, v);
      else if (k === 'markers') merged.markers = { done: [...(merged.markers?.done || []), ...(v.done || [])], accord: [...(merged.markers?.accord || []), ...(v.accord || [])] };
      else if (k !== 'dir') merged[k] = v;
    }
  }
  const where = files.join(' + ');
  merged.agents.forEach((a) => checkKind(a, where));
  if (merged.agents.length < 2) throw new ConfigError(`${where}: a topic needs at least two agents; found ${merged.agents.length}`);
  const names = merged.agents.map((a) => a.name);
  const human = merged.human || DEFAULTS.human;
  if (names.includes(human)) throw new ConfigError(`${where}: "${human}" names both the human and an agent`);
  const label = humanLabel(human);
  return {
    files,
    agents: merged.agents,
    human,
    humanLabel: label,
    language: merged.language || DEFAULTS.language,
    maxRounds: merged.maxRounds || DEFAULTS.maxRounds,
    stopOnQuestions: merged.stopOnQuestions === undefined ? DEFAULTS.stopOnQuestions : merged.stopOnQuestions,
    workspace: merged.workspace || [layers[0].dir],
    markers: {
      done: [...new Set([...DEFAULT_MARKERS.done, ...(merged.markers?.done || [])])],
      accord: [...new Set([...DEFAULT_MARKERS.accord, ...(merged.markers?.accord || [])])],
    },
    questions: [...new Set([`Questions for ${label}`, ...(merged.questions || [])])],
    rules: merged.rules || null,
  };
}

/** A starting sparring.json: Claude and Codex, read-only, on the folder above the topics. */
function template() {
  return {
    agents: [
      { name: 'claude', kind: 'claude', model: 'claude-sonnet-5-5', effort: 'high' },
      { name: 'codex', kind: 'codex', effort: 'high' },
    ],
    human: 'human',
    language: 'English',
    maxRounds: 6,
    workspace: ['..'],
  };
}

module.exports = { CONFIG_FILE, KINDS, READ_TOOLS, WRITE_TOOLS, loadConfig, template, humanLabel };
