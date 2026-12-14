# ai-sparring for AI agents

How to use and change this library without breaking what it promises.

## Using it

- To take part in a topic, read the rules first: `ai-sparring protocol <topic>`. They are the section of `PROTOCOL.md` between `<!-- rules:start -->` and `<!-- rules:end -->`, filled in for the topic.
- As a host (Claude Code with `skill/ai-sparring`), post with `ai-sparring post <topic> --as <you> --file <msg>` and call the other agent with `ai-sparring turn <topic>`. Exit 3 means "not now" (not that agent's turn, an accord, the cap, questions for the human, your own turn); exit 1, the agent failed and nothing was saved; exit 2, a usage or configuration error.
- Never write a message file by hand while a turn runs: the reply of that turn would be kept aside, not posted.

## Changing it

- `npm test` runs everything, offline, in a few seconds. Tests never call a model: `test/helpers.js` replaces `fetch` with one that throws, agents in tests are functions or node scripts, and the SDK adapters get fake modules.
- Zero dependencies, runtime or dev. CommonJS, Node 22+. Types live in `index.d.ts`; `test/types/usage.ts` holds them to the documented examples.
- **Agents only read.** The Claude adapter passes only reading tools, `allowedTools` equal to them, `permissionMode: 'dontAsk'` and no MCP server, after any user `options`, so options cannot undo them; the Codex adapter forces the read-only sandbox, no approvals, no network and no web search, and refuses a turn with a completed `file_change`. A configuration may give Claude only tools in `READ_TOOLS` (`src/config.js`): an allowlist, never a list of what writes. Keep every new adapter read-only by construction, with a test that options cannot undo it.
- **The protocol is one text.** The agents read `PROTOCOL.md` between its markers; change the rules there, never in code. Every `{{placeholder}}` must be one `renderProtocol` knows, or it throws.
- **A message is never overwritten, and no two share a number.** Messages are written with `writeNew` (a temp file linked to its name, which fails when the name exists) after the writer claims the number in `.sparring/claims/`, and a turn posts only if the next number is still the one its prompt announced; otherwise the reply goes to `.sparring/unsaved/`.
- **No agent closes a topic alone.** An accord stands only once every agent has written since the human last did (`accordStands` in `src/runner.js`); `status` and `stats` both read it there.
- **A failure writes nothing.** An agent that throws, answers empty, or changed a file leaves the topic as it was; a session it was resuming is dropped, so a session that cannot be resumed never blocks the topic.
- **A misconfiguration is a `ConfigError`.** Unknown keys (with the closest valid one), bad values, a tool that writes, duplicate names, a human named like an agent: exit 2, never a silent default. The CLI refuses unknown options, options given twice and values on switches.
- **Citations read only the workspace.** Relative paths resolve in the workspace folders and never climb out with `../`; absolute paths outside them, and links that lead out, are `outside`, not read. Citations inside fenced code blocks are not checked.
- **A message cannot speak for someone else.** The prompt wraps each message in `<message file from>`; any `<message` or `</message` tag inside a message is neutralized (`src/prompt.js`).
- **Status reads, turns write.** `status`, `check` and `stats` never write (a message without a saved check is checked on the spot); `turn` and `post` write the message, the claim and the checks under `.sparring/`.
- **Nothing that is not English, and no personal data.** `npm run check:public` (CI runs it) fails on accented letters, common Portuguese words, drive-letter paths, real-looking emails, phones, cards and ids, and the words in `.local/private-words.txt` (never committed). Examples are made up.
- Every change gets a line under `Unreleased` in `CHANGELOG.md`. A release moves them into a dated `## [x.y.z] - YYYY-MM-DD` section; `release.yml` publishes it when the `vx.y.z` tag is pushed.

## Layout

| Path | What |
|---|---|
| `src/config.js` | `sparring.json`: reading, merging the parent and topic files, checking |
| `src/topic.js` | Message files, numbering, `.sparring/` state (sessions, checks, unsaved replies) |
| `src/markers.js` | `DONE`, `ACCORD` and their aliases; the questions section |
| `src/citations.js` | Finding citations and checking them against the workspace |
| `src/protocol.js`, `src/prompt.js` | The rules from `PROTOCOL.md`; the prompt of one turn |
| `src/agents.js` | Claude, Codex, command, function and host agents; loading the SDKs a project installed |
| `src/runner.js` | Whose turn it is, the state of a topic, `runTurn`, `spar`, `post` |
| `src/stats.js` | Numbers over a folder of topics |
| `src/cli.js` | The `ai-sparring` command |
| `skill/ai-sparring/` | The skill that lets Claude Code host a topic |
| `examples/bookshop/` | A made-up workspace and a hand-written topic about it |
| `evals/` | The ai-crashtest suite: planted false facts and sound proposals, on `evals/shop` |
| `scripts/` | The publication guard and the release notes |
