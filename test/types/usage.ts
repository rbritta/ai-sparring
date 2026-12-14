// The documented examples and the public API, written against index.d.ts. `npm run test:types` checks
// that it compiles; it never runs. When docs/library.md changes an example, change it here too.
import {
  agents,
  checkCitations,
  ConfigError,
  createAgents,
  findCitations,
  folderStats,
  loadConfig,
  post,
  readEnding,
  renderProtocol,
  runTurn,
  spar,
  topicStatus,
} from '../../index';
import type { Agent, Config, FolderStats, Status, TurnDone } from '../../index';

// docs/library.md: a topic in a script
async function decide(topic: string, question: string): Promise<{ turns: number; why: string }> {
  const config = loadConfig(topic);
  post(topic, { config, as: config.human, text: question });
  const made = createAgents(config);
  const { turns, stop } = await spar(topic, { config, agents: made, onTurn: (t) => console.log(t.file) });
  return { turns: turns.length, why: stop ? stop.reason : 'maxTurns' };
}
void decide('sparring/retry-policy', 'Decide how checkout retries a busy provider.');

// docs/library.md: agents (the SDKs stand in for `import('@anthropic-ai/claude-agent-sdk')` and the Codex SDK)
declare function importSdk(): Promise<object>;
const claude: Agent = agents.claude({ sdk: importSdk, model: 'claude-sonnet-5-5', effort: 'high' });
const codex: Agent = agents.codex({ sdk: importSdk, effort: 'high' });
const other: Agent = agents.command({ name: 'other', command: 'my-agent', args: ['--stdin'] });
const fake: Agent = agents.fn('fake', ({ prompt }) => `I disagree: see src/a.js:3.\n\nDONE ${prompt.length}`);
const host: Agent = agents.host('claude');
void [claude, codex, other, fake, host];

async function oneTurn(config: Config): Promise<string> {
  const r = await runTurn('t', { config, agents: { fake }, agent: 'fake' });
  if (!r.ok) return `${r.state}: ${r.reason}`;
  const done: TurnDone = r;
  return `${done.file} ${done.accord} ${done.broken.map((b) => b.status).join(',')} ${done.usage?.inputTokens ?? 0}`;
}
void oneTurn;

const check = checkCitations('src/a.js:3', ['/repo']);
const firstStatus: string | undefined = check.citations[0]?.status;
const lines: number = findCitations('x').lines.length;
const ending: { done: boolean; accord: boolean } = readEnding('ok\nACCORD\nDONE', { done: ['DONE'], accord: ['ACCORD'] });
void [firstStatus, lines, ending];

function report(config: Config): string {
  const s: Status = topicStatus('t', config);
  const stats: FolderStats = folderStats('ring', (dir) => loadConfig(dir));
  return `${s.state} ${s.next.name} ${stats.totals.accords} ${renderProtocol(config).length}`;
}
void report;

try {
  loadConfig('nowhere');
} catch (e) {
  if (e instanceof ConfigError) console.log(e.message);
}
