# Library

Everything the CLI does, from code: `const sparring = require('ai-sparring')`. Types are in [index.d.ts](../index.d.ts). Back to the [README](../README.md).

## A topic in a script

```js
const fs = require('node:fs');
const { loadConfig, createAgents, post, spar } = require('ai-sparring');

async function decide(topic, question) {
  fs.mkdirSync(topic, { recursive: true });       // post writes into a topic folder that exists
  const config = loadConfig(topic);                // sparring.json next to the topic, checked
  post(topic, { config, as: config.human, text: question });
  const agents = createAgents(config);             // SDKs load on the first reply
  const { turns, stop } = await spar(topic, { config, agents, onTurn: (t) => console.log(t.file) });
  return { turns: turns.length, why: stop ? stop.reason : 'maxTurns' };
}

decide('sparring/retry-policy', 'Decide how checkout retries a busy provider.').then(console.log);
```

## Agents

`createAgents(config)` builds the agents of a configuration. To build your own, or to pass the SDK modules yourself:

```js
const { agents } = require('ai-sparring');

const claude = agents.claude({ sdk: () => import('@anthropic-ai/claude-agent-sdk'), model: 'claude-sonnet-5-5', effort: 'high' });
const codex = agents.codex({ sdk: () => import('@openai/codex-sdk'), effort: 'high' });
const other = agents.command({ name: 'other', command: 'my-agent', args: ['--stdin'] });
const fake = agents.fn('fake', ({ prompt }) => 'I disagree: see src/a.js:3.\n\nDONE');
```

An agent is `{ name, kind, model, reply({ prompt, session, cwd, roots, signal }) }`, and `reply` resolves to `{ text, session, model, usage }`. The runner saves `session` and passes it back on the agent's next turn. Pass agents to `runTurn` and `spar` as an object keyed by name; the names must match `sparring.json`.

- `claude` runs `query()` with only reading tools (`Read`, `Grep`, `Glob`, or some of them in `tools`), `allowedTools` set to the same list, `permissionMode: 'dontAsk'`, no MCP server (`mcpServers: {}`, `strictMcpConfig: true`), and no settings files unless `settingSources` names them. `options` adds other `query()` options; the read-only ones always win.
- `codex` starts or resumes a thread with `sandboxMode: 'read-only'`, `approvalPolicy: 'never'`, no network and no web search. A turn whose items include a completed file change is refused. `options` adds other thread options; the read-only ones always win.
- `command` spawns the program without a shell, in the first workspace folder, writes the prompt to its stdin and takes stdout as the reply. A non-zero exit is an error, with the start and the end of stderr. It runs with your permissions: nothing makes it read-only.
- `fn` wraps a function: return the text, or `{ text, session, model, usage }`.

## Functions

| Function | |
|---|---|
| `loadConfig(topicDir, { file })` | the merged, checked configuration; throws `ConfigError` |
| `createAgents(config, { sdks, cwd })` | the agents, by name; `sdks` passes `{ claude, codex }` modules instead of loading them |
| `runTurn(dir, { config, agents, agent, signal })` | one turn: `{ ok: true, file, accord, done, broken, ... }` or `{ ok: false, state, reason }` |
| `spar(dir, { config, agents, maxTurns, signal, onTurn })` | turns until the topic stops: `{ turns, stop, status }` |
| `post(dir, { config, as, text })` | a message from the human or the host |
| `topicStatus(dir, config)` | what `ai-sparring status` shows |
| `checkCitations(text, roots)` | `{ citations, checked, broken, unverified }` |
| `findCitations(text)` | the citations in a text, without reading files |
| `readEnding(text, markers)` | `{ done, accord }` |
| `renderProtocol(config)` | the rules as the agents read them |
| `buildPrompt({ config, dir, agent, messages, fresh, checks, number, round })` | the prompt of one turn |
| `folderStats(root, config)`, `topicNumbers(dir, config)` | what `ai-sparring stats` counts |

## What a turn does

1. Reads the topic and its configuration, and refuses when nobody is to be called: an accord, questions for the human, the cap, a host's turn, or messages from someone not in `sparring.json`.
2. Checks the citations of every message that has no check yet (or one made against another workspace), and saves the checks in `.sparring/checks/`.
3. Builds the prompt: the protocol and the whole topic for an agent without a session, only the new messages for one with a session, the broken citations of those messages (and of the agent's own last one) in both cases.
4. Calls the agent with its session, in the first workspace folder, with the others as extra folders. When the call fails while resuming a session, the session is dropped.
5. Saves the session, then the reply as the next message: it claims the number, writes through a temp file, never over an existing one, and only if nobody wrote to the topic meanwhile.
6. Checks the citations of the reply.
