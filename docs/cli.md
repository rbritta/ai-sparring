# CLI

The `ai-sparring` command, its configuration file and its exit codes. Back to the [README](../README.md).

## Exit codes

| Code | Meaning |
|---|---|
| 0 | done |
| 1 | an agent failed (its reply was not saved), or `check` found a broken citation |
| 2 | a usage or configuration error: an unknown command or option (with the closest one suggested), a bad `sparring.json`, a missing topic |
| 3 | nothing to do now: not that agent's turn, an accord, the cap, questions for the human, a host's turn (`turn` called nobody, `spar` ran no turn) |

Every command but `init` takes `--config <file>` (a `sparring.json` to use instead of the ones next to the topic); every command takes `--help`, which lists its options. An option it does not know is an error, never ignored, and so is an option given twice or a value on a switch.

## Commands

### `init [folder]`

Writes `sparring.json` in the folder (default: the current one): Claude and Codex, read-only on the folder above it, the human named `human`. Refuses to overwrite one that exists.

### `new <topic> [--brief <file>]`

Creates the topic folder. With `--brief`, posts the file (or stdin, with `-`) as the human's first message, and the first agent opens. The folder must not exist, be empty, or hold only the topic's own `sparring.json`, and a `sparring.json` must be found for it. A brief that cannot be read creates nothing.

### `post <topic> --as <name> [--file <file>]`

Posts a message written outside the runner, from the file or from stdin. The human posts at any time; a `host` agent only on its turn (exit 3 otherwise). An agent of another kind never posts: the runner calls it. The citations of the message are checked at once, and the broken ones printed.

### `turn <topic> [--agent <name>]`

One turn of the agent whose turn it is. With `--agent`, only if it is that agent's turn (exit 3 otherwise). Prints the file written, the time, the model and the tokens the agent reported, its citations and the broken ones, and `ACCORD` or "questions for the human" when the reply ends that way. When the reply has no `DONE` at the end, it says the reply may be cut off; the reply is saved anyway.

An agent that fails (an error, an empty reply, a Codex turn that changed a file) writes nothing and exits 1; when it was resuming a session, the session is dropped, so the next turn starts fresh. When someone else wrote to the topic during the turn, the reply did not see that message: it is kept in `.sparring/unsaved/` and not posted, and the turn can run again.

### `spar <topic> [--max-turns <n>]`

Turns until the topic stops: an accord, questions for the human (with `stopOnQuestions`), the cap, a host's turn, or `--max-turns`. Prints each turn, then why it stopped. Exit 0 after one turn or more; exit 3 when it ran none, because the topic was already stopped.

### `status <topic> [--json]`

The state (`empty`, `open`, `accord`, `questions`, `capped`), the messages per speaker, the last message, whose turn it is and which of their rounds, the broken citations (a message saved by hand is checked on the spot, and nothing is saved), and, when capped, each side's last message. An `ACCORD` that does not close the topic yet, because not every agent has written since the human, shows as such. Messages from someone who is neither an agent nor the human are listed; the runner refuses to call anyone until they are explained.

### `check <topic> [--file <message>] [--json]`

Checks the citations of every message (or one) against the workspace now, without saving anything. Exit 1 when one is broken.

### `stats <folder> [--citations] [--json]`

Numbers over every topic folder directly under the folder, each with its own configuration (or the one `--config` names):

- **reached an accord**: an agent message in the topic carries an accord that closed it (every agent had written since the human last did), even if the topic went on after it;
- **after one round**: the first accord came within the first reply of the agent that did not open the topic;
- **rounds**: replies from the agents that did not open the topic; on average, at most, and to the first accord;
- **the human wrote**: topics with at least one message from the human;
- **state now**: each topic's state as `status` gives it.

With `--citations`, it also checks every citation (slower: it reads the files).

### `protocol <topic>`

The rules as the topic's agents read them: the protocol with the topic's names, language and limits, and its house rules.

## sparring.json

A topic reads the `sparring.json` in its parent folder, then the one in its own folder; the second overrides the first key by key, and `agents` merge by name, so a topic can change one agent's `effort` and keep the rest. Paths (`workspace`, `rules`) are relative to the file that names them.

| Key | Default | |
|---|---|---|
| `agents` | | two or more, in turn order |
| `human` | `human` | lowercase name; it names the human's files (`003-dana.md`) and appears in the protocol, capitalized |
| `workspace` | the folder of the first file | a folder or a list, each of which must exist; the first is where the agents work (a `command` runs there, so its relative `args` resolve there), and citations resolve in each in order |
| `language` | `English` | what the agents write in |
| `maxRounds` | `6` | 1 to 100 |
| `stopOnQuestions` | `true` | |
| `markers` | `{ "done": ["DONE"], "accord": ["ACCORD"] }` | extra words in `done` and `accord` are accepted too; the agents are asked for the first of each |
| `questions` | `["Questions for <Human>"]` | more headings that open a section of questions for the human |
| `rules` | | a Markdown file appended to the protocol as house rules |

Agents:

| Key | Kinds | |
|---|---|---|
| `name` | all | lowercase letters, digits, `-` and `_`; names its files |
| `kind` | all | `claude`, `codex`, `command` or `host` |
| `model` | all | the model; for a host, only a label |
| `effort` | `claude`, `codex` | passed to the SDK as is (`low` to `max` for Claude; Codex's reasoning effort) |
| `tools` | `claude` | some of `Read`, `Grep` and `Glob` (all three by default); any other tool is refused, the web and MCP tools included |
| `settingSources` | `claude` | settings files to load (`user`, `project`, `local`); none by default, so your own Claude Code settings do not leak in |
| `codexPath` | `codex` | the codex binary to run instead of the SDK's |
| `command`, `args` | `command` | the program, spawned without a shell, with the prompt on stdin, in the first workspace folder; on Windows, a `.cmd` (any CLI installed by npm) needs a shell, so run its JavaScript file with `node` instead |

The CLI loads each SDK from where your project installed it: it searches `node_modules` upward from the folders of the `sparring.json` files, then from the current folder.
