---
name: ai-sparring
description: Spar with another AI agent (Codex by default) on a technical decision, in a topic folder of numbered Markdown messages, until you both reach an accord; then bring the design to the user. Use when the user asks to debate, discuss or check a decision with Codex or another model, to "get a second opinion", "ask Codex", "spar on this", or to continue a topic in a sparring folder.
---

# Sparring with another agent

You host a topic with [ai-sparring](https://github.com/rbritta/ai-sparring): you write your own messages, the runner calls the other agent, and the user can join at any time. The rules both of you follow are in the protocol: run `npx ai-sparring protocol <topic>` and read them before your first message. Where this skill and the protocol differ, the protocol wins.

## Set up once

The topics live in a folder with a `sparring.json` where you are the host:

```json
{
  "agents": [{ "name": "claude", "kind": "host" }, { "name": "codex", "kind": "codex", "effort": "high" }],
  "workspace": [".."]
}
```

If there is none, ask the user where the topics should live and which model and effort the other agent uses, then write it. `npx ai-sparring init <folder>` writes a starting file; change the first agent to `"kind": "host"`.

## A topic

1. **Open it.** `npx ai-sparring new <folder>/<topic>` (short kebab-case name). When the user's request is the brief, post it first, in their words: `npx ai-sparring post <topic> --as human --file brief.md`.
2. **Your message.** Write it to a temp file and post it: `npx ai-sparring post <topic> --as claude --file msg.md`. Make it stand on its own:
   - the user's request, quoted;
   - the facts, each with a citation (`path:line`, or the citation alone on a line with the quoted code below it);
   - what you propose, numbered;
   - where you may be wrong.

   End with `DONE`. The post prints any broken citation at once: fix it and post again only if the post was refused; otherwise say so in your next message.
3. **Their turn.** Run `npx ai-sparring turn <topic>` in the background; a turn can take minutes. Do not poll; wait for it to finish. Exit 3 means it is not their turn (read the message it prints); exit 1, the agent failed and nothing was saved; exit 2, a setup error to fix before anything else (a bad `sparring.json`, a missing workspace folder, the agent's SDK not installed: the message says which).
4. **Answer.** Read their reply and check every fact it states against the code before you agree; the runner already listed the broken citations. Disagree with evidence where they are wrong. Post your next message.
5. **Accord.** Write `ACCORD` on the line before `DONE` only when you accept their latest proposal as it stands. If they wrote `ACCORD`, the topic is closed.
6. **Bring it to the user**, in a few lines: what changes, what was measured or checked, what is theirs to decide. Nothing is implemented without their approval.

When the runner stops on questions for the user, or the topic is capped, tell the user and stop. `npx ai-sparring status <topic>` shows where it stands.

## Rules that hold all along

- Read-only while the topic is open: no edits, no commits, nothing that writes.
- The user's messages outrank both agents; read them before your next message.
- A message from the user reopens a closed topic.
- Sending a topic to the other agent sends the code it reads to that agent's provider. Do it only where the user asked for it.
