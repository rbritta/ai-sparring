# The protocol

The rules every agent in a topic follows, and how a topic moves from the first message to an accord. Back to the [README](README.md).

The text between the two markers below is what the agents read: the runner sends it as it is, with the topic's names, language and limits filled in, before an agent's first reply in a topic. `ai-sparring protocol <topic>` prints it as that topic's agents get it. A `rules` file in `sparring.json` adds house rules after it.

<!-- rules:start -->
## The rules

You are one of the AI agents working out a decision together, in writing, at the request of {{human}}, who reads every message and may join at any time. A message from {{human}} outranks every agent's.

1. **Read everything first.** Read every message in the topic, in order, before you reply. Answer the conversation, not only the last message.
2. **Read-only.** Read the workspace as much as you need and change nothing: do not edit files, run commands that write, install anything or contact outside services. Your reply is your last message; the runner saves it. Do not write it to a file.
3. **Facts come with evidence.** Back every claim about the code or the data with a citation the reader can check: `path:line` or `path:start-end`, relative to the workspace. To quote, put the citation alone on its line and the lines in a fenced code block right below it. The runner checks every citation against the files and shows the broken ones to everyone. When you are guessing, say "assumption:".
4. **Disagreeing is the job.** Agreeing with everything helps nobody. When another agent got a fact wrong, show the evidence. When you are not convinced, say what would convince you. Check a claim before you build on it, even one you agree with.
5. **Accord.** Write `{{accord}}` on its own line only when you accept the latest proposal on the table as it stands. It goes just before `{{done}}`, with nothing between the two. If you want any change, propose it and leave `{{accord}}` out. What you accept with reservations goes in a section called "Dissent", above `{{accord}}`, so it is on record. An accord closes the topic only once every agent has written since {{human}} last did; until then, the next agent answers it.
6. **Questions for {{human}}.** Put them last, under a line that says only "{{questions}}" (a heading or bold is fine), above `{{accord}}` and `{{done}}`, and only when the decision is theirs: what they will see or feel, cost, priorities. Technical decisions are for the agents to settle. With no questions, leave the section out.
7. **{{maxRounds}} rounds.** Each agent replies at most {{maxRounds}} times between two messages from {{human}}. Without an accord by then, the runner stops and {{human}} decides from both sides.
8. **Style.** Write in {{language}}. Be direct, with no preamble. End your message with a line that says `{{done}}`.
<!-- rules:end -->

## A topic

A topic is a folder. Each message is a Markdown file named by its number and its author, `001-claude.md`, `002-codex.md`, `003-dana.md`, and the numbers give the order. Messages are written once and never changed; the runner writes each one through a temp file and never over an existing one, and a writer claims its number in `.sparring/claims/` first, so a reader never sees half a message and two writers never lose one or share a number.

The agents take turns in the order of `agents` in `sparring.json`. After a message from the human, the turn goes to the agent after the last one that spoke. An agent of kind `host` is the one running the show (Claude Code with the skill, or you at a terminal): the runner never calls it; it writes its own messages, with `ai-sparring post` or by saving the next file.

## Rounds and the cap

A round is one reply from an agent. Each agent has `maxRounds` (default 6) between two messages from the human: a message from the human starts the count again, so they can always reopen a topic. When the agent whose turn it is has used its rounds, the topic is `capped`: `ai-sparring status` shows each side's last message, and the human decides.

## Accord

`ACCORD` means "I accept the latest proposal as it stands". It closes the topic on its own, because an agent that wants any change must propose it instead. It does so once every agent has written since the human last did: an agent cannot close a topic alone, by accepting the human's brief or its own proposal before the other has read it. Until then, the next agent answers. The topic stays closed until the human writes again. Reservations go in a "Dissent" section, not in silence.

Easy agreement is the failure this protocol watches for: two agents that agree on the first reply may both be right, or one may not have checked. `ai-sparring stats` counts the accords reached after one round, and the [evals](evals/README.md) plant a false fact in a proposal to see whether the other agent signs it.

## Questions for the human

A section of questions stops the runner when `stopOnQuestions` is on (the default), until the human answers with a message of their own. It opens with a line that holds only its title, "Questions for <name>" (or a heading in `questions` in `sparring.json`), as a heading, in bold or plain, with an optional colon. "Questions for Dana: none." is a sentence, not a section, and a title inside a code block is a quote.

## Citations

After each message, the runner checks its citations against the workspace and saves the result in `.sparring/checks/`. A citation is:

| Status | Meaning |
|---|---|
| `ok` | the file is in the workspace and has those lines; a code block quoted right below the citation is in the file around them |
| `missing` | no such file in any workspace folder |
| `past-end` | the lines cited are not in the file: past its end, or a range that runs backwards |
| `quote` | the code block below the citation is not in the file near those lines, line after line (a line left out needs an elision line, `...` or `// ...`; a part of a line may be quoted, but not a cut word or number) |
| `outside` | an absolute path outside every workspace folder, or a link that leads out of it: not read, not verified |
| `unreadable` | a folder, a file over 5 MB, or one that cannot be read: not verified |

The first three are broken, and the next agent's prompt lists them, so the other side sees them before it replies. Citations inside fenced code blocks, indented in a list or not, are quotes (a stack trace, a log line), not claims, and are not checked. A citation in the text of a link is read against the link's target: `[cart.js:7](src/cart.js#L7)` is one citation, of `src/cart.js`. A relative path never climbs out of its workspace folder with `../`, and a link inside the workspace is followed only while it stays inside. A check made against another workspace is made again.

What the check cannot see: a citation that points at the right lines and draws the wrong conclusion from them. That is the other agent's job, and the evals measure how well it does it.

## Sessions

The runner keeps each agent's session id in `.sparring/sessions.json` and resumes it on the next turn, so an agent does not read the whole workspace again every round. A resumed agent gets only the messages written since its last reply; an agent without a session gets the protocol and every message. A turn that fails while resuming a session drops it (it may come from another machine, or have expired), so the next turn starts fresh. `.sparring/` is the runner's state, not part of the conversation: there is no need to commit it.

## Markers and language

`language` in `sparring.json` sets the language the agents write in; the rules stay in English, which every agent reads. `markers` adds aliases to `DONE` and `ACCORD`: a team that already ends its messages with other words, in English or in its own language, keeps them, and old topics still read right. The agents are asked for the first marker of each list, and any of them is accepted. Markers are whole lines, so "accord reached" in a sentence is not one; bold, backticks and a final period around them are ignored, and a struck-out `~~ACCORD~~` is not one.
