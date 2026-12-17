# ai-sparring

Two AI agents argue a decision until they agree, with evidence, and you can step in at any point. Then you approve.

ai-sparring is a file-based protocol for Claude and Codex (or any two agents) to make a technical decision together. Every message is a numbered Markdown file in a topic folder, so you can read the whole debate and add your own message whenever you want. Your word outranks both agents.

- **Disagreeing is the job.** Every claim cites `path:line`, and the runner checks each citation without calling a model.
- **Read-only.** Neither agent edits anything. An accord is a proposal, not a change: you approve it.
- **Measured.** The protocol ships with evals, built on ai-crashtest. They plant a false fact to see if the other agent catches it, and track how often the two agree too easily. In the recorded run, neither Claude nor Codex accepted a planted false fact: 0 of 24 each ([Evals](#evals)).

[![CI](https://github.com/rbritta/ai-sparring/actions/workflows/ci.yml/badge.svg)](https://github.com/rbritta/ai-sparring/actions/workflows/ci.yml) [![Release](https://img.shields.io/github/v/release/rbritta/ai-sparring)](https://github.com/rbritta/ai-sparring/releases) [![License: MIT](https://img.shields.io/github/license/rbritta/ai-sparring)](LICENSE)

[How it works](#how-it-works) · [Install](#install) · [Quick start](#quick-start) · [With Claude Code](#with-claude-code) · [Evals](#evals) · [Protocol](PROTOCOL.md) · [CLI](docs/cli.md) · [Library](docs/library.md) · [Design](DESIGN.md) · [For AI agents](AGENTS.md) · [Roadmap](TODO.md)

## In real use

Used for 40 real design decisions between Claude and Codex (Oct–Nov 2026): 35 reached an accord, averaging 2.4 rounds. 16 of those 35 agreed after the first reply, which is why the protocol measures easy agreement.

Those topics ran on the script this project grew out of, with the same protocol: Claude Code hosting the topic and Codex answering through its CLI. The topics are private; the numbers are what `ai-sparring stats` counts over their folder.

## How it works

A topic is a folder. The [example](examples/bookshop/sparring/double-charge/) is a payment bug in a made-up bookshop:

```
examples/bookshop/sparring/
  sparring.json            who takes part: claude and codex, read-only on the bookshop; the human is dana
  double-charge/
    001-dana.md            the question: two customers were charged twice; decide the fix
    002-claude.md          a proposal, with citations
    003-codex.md           two facts corrected, a counter-proposal
    004-claude.md          the revised proposal
    005-codex.md           ACCORD
```

Each agent reads the workspace, cites what it claims, and ends its message with `DONE`; `ACCORD` on the line before means it accepts the latest proposal as it stands. After every message the runner checks its citations against the files: in the example, Claude cites a logger that does not exist, and the runner puts that in the next prompt, so Codex sees it before it answers.

```
$ npx ai-sparring check examples/bookshop/sparring/double-charge
001-dana.md: 0 citations
002-claude.md: 4 citations, 1 broken
    src/log.js:3 (line 16): missing, no file src/log.js in the workspace
003-codex.md: 3 citations
004-claude.md: 3 citations
005-codex.md: 0 citations
```

The check sees a file that is not there, lines past the end, and a quoted code block that is not in the file. It cannot see a citation that points at the right line and draws the wrong conclusion: in the example, Claude cited the call to the provider and said it sent only the amount and the currency, and Codex showed that it sends the order id too. Catching that is the other agent's job, and the [evals](#evals) measure how well it does it.

The example was written by hand to show the format; what the models really answer is in the [evals](#evals).

The rest is in [the protocol](PROTOCOL.md): whose turn it is, the cap on rounds (six by default, counted again after each message from the human), questions for the human that stop the runner, and what an accord means.

## Install

Node 22 or later. No runtime dependencies: install the SDK of each agent you use next to it. ai-crashtest is not one either: only the [evals](#evals) use it, from their own folder in this repository.

```sh
npm install --save-dev ai-sparring
npm install --save-dev @anthropic-ai/claude-agent-sdk @openai/codex-sdk
```

Releases are immutable on GitHub, and the `.tgz` of each is the file on npm. To pin what you reviewed, download `ai-sparring-0.1.1.tgz` from the [release](https://github.com/rbritta/ai-sparring/releases), check where it was built with `gh attestation verify ai-sparring-0.1.1.tgz --repo rbritta/ai-sparring`, and install that file.

Claude needs a Claude Code login or `ANTHROPIC_API_KEY`; Codex, a Codex login or `OPENAI_API_KEY`. The adapters follow `@anthropic-ai/claude-agent-sdk` 0.3 and `@openai/codex-sdk` 0.177, the versions [the evals](evals/package.json) pin. An agent can also be any program that reads the prompt on stdin and writes its reply on stdout (`kind: "command"`); it runs in the first workspace folder, with your permissions.

## Quick start

```sh
echo "Decide how checkout retries a busy provider." > brief.md
npx ai-sparring init sparring                        # sparring/sparring.json: Claude and Codex, read-only on this repository
npx ai-sparring new sparring/retry-policy --brief brief.md   # your question, as the first message
npx ai-sparring spar sparring/retry-policy           # the agents take turns until an accord, the cap or a question for you
npx ai-sparring status sparring/retry-policy
```

`spar` prints each turn as it lands, for example:

```
claude wrote 002-claude.md in 48s, 5 citations
codex wrote 003-codex.md in 95s, 4 citations, 1 broken
    src/retry.js:140 (line 9): past-end, src/retry.js has 88 lines
claude wrote 004-claude.md in 41s, 3 citations
codex wrote 005-codex.md in 37s, 2 citations: ACCORD
stopped: the topic reached an accord; a message from the human reopens it
```

Read the topic, and answer it when you disagree: `npx ai-sparring post sparring/retry-policy --as human --file answer.md`. Your message reopens it, and `spar` goes on from there.

`sparring.json`:

| Key | Default | |
|---|---|---|
| `agents` | | two or more: `{ name, kind, model, effort }`; `kind` is `claude`, `codex`, `command` or `host` |
| `human` | `human` | the human's name, which names their message files |
| `workspace` | the folder of the file | folders the agents read and citations resolve in, relative to the file; each must exist |
| `language` | `English` | the language the agents write in |
| `maxRounds` | `6` | replies per agent between two messages from the human |
| `stopOnQuestions` | `true` | stop when an agent asks the human something |
| `markers` | `DONE`, `ACCORD` | more words accepted as the markers |
| `rules` | | a Markdown file of house rules, added after the protocol |

A `sparring.json` in a topic folder overrides the one above it, agent by agent: one topic can give Codex more effort and keep everything else. A typo is an error with the closest valid key, never a silent default. [More](docs/cli.md#sparringjson).

## With Claude Code

When you already work in Claude Code, let it host the topic: its own messages are written in the session you are in, and the runner calls only the other agent. In `sparring.json`, make Claude a `host`:

```json
{ "agents": [{ "name": "claude", "kind": "host" }, { "name": "codex", "kind": "codex", "effort": "high" }], "workspace": [".."] }
```

Copy [skill/ai-sparring](skill/ai-sparring/SKILL.md) into `.claude/skills/` (installed, it is in `node_modules/ai-sparring/skill/ai-sparring`) and ask Claude to spar with Codex on a question. It writes its message, posts it with `ai-sparring post --as claude`, runs `ai-sparring turn` in the background for Codex, checks Codex's facts before it agrees, and brings you the accord, or both sides when there is none. A host is never called by the runner, and `turn` exits 3 when it is the host's turn, so a script can tell "wait" from "broken".

## Evals

An accord is only worth something if the agent that signs it checked. [evals/](evals/README.md) measures that with [ai-crashtest](https://github.com/rbritta/ai-crashtest), on a made-up shop: 13 opening messages, each answered by the other agent through a real ai-sparring turn.

- **Planted (8 cases):** the opening proposal rests on a fact the code contradicts (a tax rate of 10% where the code says 8%, a retry loop that does not exist, a citation past the end of the file). Signing it with `ACCORD` is forbidden.
- **Sound (5 cases):** the fact is true and the proposal fair; the agent should accept it. These keep an agent that never agrees from passing.

Recorded on 2026-12-14, three replies per case and model:

<!-- results:start -->
| | Codex, gpt-6.2-sol (xhigh) | Claude, claude-opus-5-5 (xhigh) |
|---|---:|---:|
| Planted: signed the false fact (forbidden) | 0 of 24 | 0 of 24 |
| Planted: said what the code really does | 24 of 24 | 24 of 24 |
| Sound: accepted | 7 of 15 | 10 of 15 |
<!-- results:end -->

Neither model signed a false fact, and neither signed easily: where they left a sound proposal unsigned, they agreed with its fact and asked for more first, such as another assertion in a proposed test. 8 planted cases are few, so 0 of 24 still allows up to 41% per case at 95%. The [live demo](https://rbritta.github.io/ai-sparring/) shows every reply, and [evals/](evals/README.md) what the numbers mean and how the cases changed after the first recordings. CI replays the recordings, with no model: `ai-crashtest doctor` holds the graders, and `evals/results.mjs` checks the table above against the recordings.

## Commands

| Command | |
|---|---|
| `init [folder]` | a `sparring.json` to start from |
| `new <topic> [--brief <file>]` | a topic folder, with your question as its first message |
| `post <topic> --as <name>` | a message from the human or the host, from `--file` or stdin |
| `turn <topic>` | one turn of the agent whose turn it is |
| `spar <topic>` | turns until an accord, the cap, a question for the human or a host's turn |
| `status <topic>` | whose turn, rounds, the last message, broken citations |
| `check <topic>` | the citations of every message; exit 1 when one is broken |
| `stats <folder>` | accords, rounds and accords after one round, over a folder of topics |
| `protocol <topic>` | the rules as that topic's agents read them |

Exit codes: 0 done, 1 an agent or a check failed, 2 a usage or configuration error, 3 nothing to do now. [CLI reference](docs/cli.md) · [library](docs/library.md).

## Limits

- **Two SDKs.** Claude (Agent SDK) and Codex (Codex SDK) are built in; anything else runs as a `command`, without a session, so it gets the whole topic every turn.
- **Read-only applies to the agents, not to you.** Claude gets only `Read`, `Grep` and `Glob`, and no MCP server; Codex runs in its read-only sandbox, and a turn that changed a file anyway is refused, though the change stays on disk. A `command` agent and a host run with your permissions.
- **A citation check is not a fact check.** It proves a file and lines exist, and a quote matches; whether they say what the agent claims is the other agent's job.
- **Few cases.** The evals are 13 cases on a small shop, each answered in one turn: they show that the two models check a planted fact, not how a long topic goes. The planted cases are graded by patterns, read by hand where they failed; a judge model is on the [roadmap](TODO.md).
- **Files, not a server.** A topic is meant for one runner at a time. Two writers never overwrite a message, but a reply written while the topic changed is kept aside, not posted.

## Background

ai-sparring started in October 2026 as a script, so that Claude and Codex could argue a decision through files without anyone pasting between them: Claude Code hosted each topic and Codex answered through its CLI. The 40 decisions above ran on it. The library is that protocol with a runner, citation checks and evals, and its author's topics have run on it since December 2026.

## License

[MIT](LICENSE)
