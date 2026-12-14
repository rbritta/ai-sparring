# Design

Why ai-sparring is built the way it is, what it gives up for that, and where it sits next to other tools that put models in a debate.

The question it answers is narrow: *two agents looked at my code and agree on a fix; did they check, or did they just agree?* Everything below follows from taking the second half seriously.

## Decisions

**Files, not a chat.** A topic is a folder of numbered Markdown messages. The human reads it in any editor, answers with a file of their own at any point, and the whole decision stays next to the code it is about, reviewable in a pull request. Nothing runs in the background between turns; a turn is one command, and a topic can sit for a week and pick up where it stopped.

**The human outranks the agents, and reopens a topic by writing.** A message from the human is marked as outranking in the next prompt, starts every agent's count of rounds again, and reopens a topic that reached an accord. Questions only the human can answer (what they will see, cost, priorities) stop the runner until they do; technical questions are the agents' to settle.

**An accord is one marker, and it means "as it stands".** `ACCORD` accepts the latest proposal without changes; an agent that wants any change proposes it and leaves the marker out. That makes the end of a topic a fact the runner can read, not a judgment about whether two long messages agree. It stands only once every agent has written since the human last did, so no agent closes a topic alone by signing the brief or its own proposal. Reservations go in a "Dissent" section instead of in silence.

**Citations are checked without a model.** Every claim about the code comes with `path:line`; after every message, the runner checks that the file is in the workspace, the lines exist, and a quoted code block is really there, and the broken ones go into the next agent's prompt. It is cheap and certain where it applies, and it frees the other agent to argue about what the code means instead of whether it exists: a quote must be the cited lines in order, with a gap only where it shows one. The check reads only the workspace: a relative path never climbs out of it, a link is followed only while it stays inside, and an absolute path elsewhere is reported as not verified, not read.

**Read-only by construction, not by request.** The protocol asks the agents to change nothing, and the adapters make sure: Claude gets `Read`, `Grep` and `Glob` and no MCP server, with everything else denied without asking; Codex runs in its read-only sandbox with no approvals and no network, and a turn that changed a file anyway is refused and its reply not saved. The tools a configuration may give Claude are a list of the ones that read, not a list of the ones that write: a tool added to the SDK later is refused until it is known to only read.

**Sessions continue.** Each agent's session or thread is resumed on its next turn, so it does not read the repository again every round; it gets only the messages written since its last reply. An agent without a session (a `command`, or one whose session was lost) gets the protocol and the whole topic. A session that fails to resume, because it came from another machine or expired, is dropped, so the topic does not stay stuck on it.

**The documentation is the prompt.** The rules the agents read are the section of [PROTOCOL.md](PROTOCOL.md) between its two markers, filled in with the topic's names and limits, so what a person reads about the protocol cannot drift from what the agents are told.

**Nothing is lost, nothing is overwritten.** A message is written through a temp file and linked to its name, which fails if the name is taken, and its number is claimed first, so two writers never share one. A reply written while someone else posted did not see that message, so it is kept in `.sparring/unsaved/` instead of posted after it.

**The debate itself is measured.** Two agents that agree on the first reply may both be right, or one may have signed without checking. `stats` counts accords after one round over a folder of topics, and the evals plant false facts in proposals to measure, per model, how often the other agent signs them, with sound proposals next to them so an agent that never agrees does not score well.

**Zero dependencies.** One CommonJS package, Node 22 or later. The SDKs are not dependencies: the CLI loads the versions your project installed, and the library takes the modules you pass.

## What it gives up

- **Two agents at a time, in turn.** It supports more than two in round-robin order, but the protocol, the accord and the stats are written for a pair. There is no panel, no vote and no chairman that merges answers.
- **A citation check is not a fact check.** It proves the lines exist; whether they say what the agent claims is the other agent's job. The evals measure how well each model does it.
- **No live view.** A topic is files; to watch it, read the folder. `spar` prints each turn as it lands.
- **One runner per topic.** Concurrent writers never lose a message, but two runners on one topic would waste turns.
- **The host is trusted.** A `host` agent (Claude Code with the skill, or a person) posts its own messages with its own permissions; the runner checks its citations like anyone's, and cannot make it read-only.

## Next to other tools

Putting models in a debate is not new, and several projects do it well. These are the ones closest in spirit, as their own documentation describes them.

| Project | What it does |
|---|---|
| [llm-council](https://github.com/karpathy/llm-council) | Several models answer one question, review each other's answers anonymously, and a chairman model writes the final answer. |
| [argue](https://github.com/onevcat/argue) | A harness-agnostic package for multi-agent consensus: agents debate over rounds and report a consensus. |
| [duo](https://github.com/URounder/duo) | Debate-driven development with the Claude Code and Codex CLIs. |
| [MassGen](https://pypi.org/project/massgen/) | Agents coordinated through redundancy and iterative refinement, usable as a skill from Claude Code and Codex. |

ai-sparring takes a narrower route: a debate about a codebase, between two agents that may only read it, where every claim carries a citation the runner checks, a person can join by writing a file, an accord is one marker with a fixed meaning, and the question "did they check?" is answered by evals rather than assumed.
