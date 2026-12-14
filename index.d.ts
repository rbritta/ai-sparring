// Types for ai-sparring. The package is CommonJS: `const { runTurn } = require('ai-sparring')`.

export type AgentKind = 'claude' | 'codex' | 'command' | 'host';

export interface AgentConfig {
  name: string;
  kind: AgentKind;
  model?: string;
  effort?: string;
  /** claude: some of Read, Grep and Glob (all three by default); any other tool is refused. */
  tools?: string[];
  /** claude: settings files to load; none by default. */
  settingSources?: Array<'user' | 'project' | 'local'>;
  /** codex: the codex binary to run instead of the SDK's own. */
  codexPath?: string;
  /** command: the program to spawn (no shell) and its arguments. */
  command?: string;
  args?: string[];
}

/** The configuration of a topic, as `loadConfig` returns it: both sparring.json files merged and checked. */
export interface Config {
  files: string[];
  agents: AgentConfig[];
  /** The human's name, which names their message files. */
  human: string;
  /** How the protocol calls the human: the name capitalized, or "the human". */
  humanLabel: string;
  language: string;
  maxRounds: number;
  stopOnQuestions: boolean;
  /** Absolute folders the agents read and citations resolve in; the first is the agents' working folder. */
  workspace: string[];
  markers: { done: string[]; accord: string[] };
  questions: string[];
  rules: { file: string; text: string } | null;
}

export function loadConfig(topicDir: string, options?: { file?: string }): Config;
export function configTemplate(): object;
export const CONFIG_FILE: 'sparring.json';

export interface Usage {
  inputTokens: number | null;
  outputTokens: number | null;
}

export interface ReplyContext {
  prompt: string;
  session: string | null;
  cwd: string;
  roots: string[];
  signal?: AbortSignal;
}

export interface Reply {
  text: string;
  session: string | null;
  model: string | null;
  usage: Usage | null;
}

export interface Agent {
  name: string;
  kind: AgentKind | 'function';
  model: string | null;
  reply?(ctx: ReplyContext): Promise<Reply>;
}

type Lazy<T> = T | Promise<T> | (() => T | Promise<T>);

export const agents: {
  claude(options: {
    name?: string;
    /** The @anthropic-ai/claude-agent-sdk module, or a function that imports it. */
    sdk: Lazy<object>;
    model?: string;
    effort?: string;
    tools?: string[];
    settingSources?: Array<'user' | 'project' | 'local'>;
    /** More query() options; the read-only ones (tools, permissions) always win. */
    options?: object;
  }): Agent;
  codex(options: {
    name?: string;
    /** The @openai/codex-sdk module, or a function that imports it. */
    sdk: Lazy<object>;
    model?: string;
    effort?: string;
    codexPath?: string;
    /** More thread options; the read-only ones (sandbox, approvals, network) always win. */
    options?: object;
  }): Agent;
  command(options: { name: string; command: string; args?: string[]; model?: string; env?: Record<string, string> }): Agent;
  fn(name: string, fn: (ctx: ReplyContext) => string | Partial<Reply> | Promise<string | Partial<Reply>>, options?: { model?: string | null }): Agent;
  host(name: string, options?: { model?: string | null }): Agent;
};

export function createAgents(config: Config, options?: { sdks?: { claude?: Lazy<object>; codex?: Lazy<object> }; cwd?: string }): Record<string, Agent>;
export function importInstalled(name: string, dirs: string[]): Promise<any>;

export type CitationStatus = 'ok' | 'missing' | 'past-end' | 'quote' | 'outside' | 'unreadable';

export interface Citation {
  raw: string;
  file: string;
  start: number;
  end: number;
  /** The line of the message it is on, from 1. */
  line: number;
  column: number;
  status?: CitationStatus;
  detail?: string;
  resolved?: string;
  quoted?: boolean;
}

export interface CitationCheck {
  citations: Citation[];
  checked: number;
  broken: Citation[];
  unverified: Citation[];
}

export function findCitations(text: string): { citations: Citation[]; lines: string[] };
export function checkCitations(text: string, roots?: string[]): CitationCheck;

export function readEnding(text: string, markers?: { done: string[]; accord: string[] }): { done: boolean; accord: boolean };
export function hasQuestions(text: string, headings: string[]): boolean;

export interface MessageFile {
  n: number;
  speaker: string;
  file: string;
  path: string;
}

export interface Message extends MessageFile {
  text: string;
  done: boolean;
  accord: boolean;
  questions: boolean;
}

export function listMessages(dir: string): MessageFile[];
export function readMessages(dir: string, config: Config): Message[];

export type TopicState = 'empty' | 'open' | 'accord' | 'questions' | 'capped';

export interface Status {
  dir: string;
  state: TopicState;
  messages: Array<MessageFile & { done: boolean; accord: boolean; questions: boolean; chars: number }>;
  last: { file: string; speaker: string; done: boolean; accord: boolean; questions: boolean } | null;
  next: { name: string; kind: AgentKind; round: number; maxRounds: number };
  rounds: Record<string, number>;
  strangers: string[];
  broken: Array<{ file: string; broken: Citation[] }>;
}

/** With `check: false`, only the saved checks are reported, and no file of the workspace is read. */
export function topicStatus(dir: string, config: Config, options?: { check?: boolean }): Status;
export function nextAgent(config: Config, messages: Array<{ speaker: string }>): AgentConfig;

export interface TurnDone {
  ok: true;
  file: string;
  path: string;
  agent: string;
  done: boolean;
  accord: boolean;
  questions: boolean;
  citations: number;
  broken: Citation[];
  model: string | null;
  usage: Usage | null;
  ms: number;
  resumed: boolean;
}

export interface NoTurn {
  ok: false;
  state: TopicState | 'host';
  reason: string;
  host?: string;
}

export function runTurn(dir: string, options: { config: Config; agents: Record<string, Agent>; agent?: string; signal?: AbortSignal }): Promise<TurnDone | NoTurn>;
export function spar(
  dir: string,
  options: { config: Config; agents: Record<string, Agent>; maxTurns?: number; signal?: AbortSignal; onTurn?: (turn: TurnDone) => void },
): Promise<{ turns: TurnDone[]; stop: NoTurn | null; status: Status }>;

export type Posted =
  | { ok: true; file: string; path: string; done: boolean; accord: boolean; citations: number; broken: Citation[] }
  | NoTurn;
export function post(dir: string, options: { config: Config; as: string; text: string }): Posted;

export function renderProtocol(config: Config): string;
export function buildPrompt(options: {
  config: Config;
  dir: string;
  agent: AgentConfig;
  messages: Message[];
  fresh: boolean;
  checks?: Record<string, { broken: Citation[] }>;
  number: number;
  round: number;
}): string;

export interface TopicNumbers {
  topic: string;
  state: TopicState;
  messages: number;
  rounds: number;
  human: number;
  accord: boolean;
  roundsToAccord: number | null;
  firstRoundAccord: boolean;
  citations?: number;
  brokenCitations?: number;
}

export interface FolderStats {
  root: string;
  totals: {
    topics: number;
    accords: number;
    firstRoundAccords: number;
    meanRounds: number | null;
    meanRoundsToAccord: number | null;
    maxRounds: number | null;
    topicsWithHuman: number;
    byState: Partial<Record<TopicState, number>>;
    citations?: number;
    brokenCitations?: number;
  };
  topics: TopicNumbers[];
}

export function topicNumbers(dir: string, config: Config, options?: { citations?: boolean }): TopicNumbers;
export function folderStats(root: string, config: Config | ((topicDir: string) => Config), options?: { citations?: boolean }): FolderStats;

export class ConfigError extends Error {}
