# Changelog

All notable changes to this project are documented here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow [Semantic Versioning](https://semver.org/).

## [Unreleased]

### Fixed

- A message with a long run of spaces no longer stalls a turn or a post. Trimming the end of a message, and escaping a `<message>` tag quoted inside one, took time quadratic in the run: 150,000 spaces held a turn for about a minute. Both are linear now. Found by CodeQL (`js/polynomial-redos`).

## [0.1.1] - 2026-12-14

The evals are recorded: neither Codex (gpt-6.2-sol) nor Claude (Opus 5.5) signed a planted false fact, and neither signed easily.

### Changed

- Rules 5 and 6 of the protocol say where the end of a message goes: a Dissent section and the questions for the human go above `ACCORD`, and `ACCORD` sits just before `DONE`. An agent wrote `ACCORD`, then its Dissent section, then `DONE`, which the runner does not read as an accord.

### Added

- The evals' results, in the README and in `evals/README.md`: 0 of 24 planted false facts signed by either model, 24 of 24 replies that said what the code really does, and 7 (Codex) and 10 (Claude) of 15 sound proposals accepted. `evals/results.mjs` builds the table from the recordings, and CI checks both README files against it.
- A live demo on GitHub Pages: the report of both models' replies, replayed from the recordings.

### Fixed

- Evals: four sound proposals had real gaps that a careful reviewer should not sign, and were rewritten; the patterns of the planted cases now pass fifteen right answers they had failed, and every near miss still fails. ai-crashtest 0.5.1.

## [0.1.0] - 2026-12-14

First release, on npm as `ai-sparring`.

- The protocol (`PROTOCOL.md`): numbered Markdown messages in a topic folder, turns in the order of `sparring.json`, `DONE` and `ACCORD` as whole-line markers, an accord that closes a topic only once every agent has written since the human, a cap on rounds counted again after each message from the human, questions for the human that stop the runner, house rules after the protocol.
- Agents: Claude through the Claude Agent SDK (only `Read`, `Grep` and `Glob`, no MCP server) and Codex through the Codex SDK (its read-only sandbox), read-only by construction and resumed between turns, a session that fails to resume dropped; any program through stdin and stdout; a host that posts its own messages; a function, for tests and code.
- Citations (`path:line`, `path:start-end`, `path#Lstart-Lend`) checked against the workspace after every message: missing files, lines past the end, quoted code that is not in the file line after line. Nothing outside the workspace is read, through a path or a link. The broken ones go into the next agent's prompt.
- The CLI: `init`, `new`, `post`, `turn`, `spar`, `status`, `check`, `stats`, `protocol`, with exit code 3 for "nothing to do now".
- `stats` over a folder of topics: accords, rounds, accords after one round.
- A skill for Claude Code to host a topic.
- Evals on a made-up shop, graded with ai-crashtest: 8 proposals built on a planted false fact and 5 sound ones, with replies that agree in other words proven to fail. Not recorded yet.

[Unreleased]: https://github.com/rbritta/ai-sparring/compare/v0.1.1...HEAD
[0.1.1]: https://github.com/rbritta/ai-sparring/compare/v0.1.0...v0.1.1
[0.1.0]: https://github.com/rbritta/ai-sparring/releases/tag/v0.1.0
