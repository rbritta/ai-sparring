# Changelog

All notable changes to this project are documented here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow [Semantic Versioning](https://semver.org/).

## [Unreleased]

## [0.1.0] - 2026-12-14

First release, on npm as `ai-sparring`.

- The protocol (`PROTOCOL.md`): numbered Markdown messages in a topic folder, turns in the order of `sparring.json`, `DONE` and `ACCORD` as whole-line markers, an accord that closes a topic only once every agent has written since the human, a cap on rounds counted again after each message from the human, questions for the human that stop the runner, house rules after the protocol.
- Agents: Claude through the Claude Agent SDK (only `Read`, `Grep` and `Glob`, no MCP server) and Codex through the Codex SDK (its read-only sandbox), read-only by construction and resumed between turns, a session that fails to resume dropped; any program through stdin and stdout; a host that posts its own messages; a function, for tests and code.
- Citations (`path:line`, `path:start-end`, `path#Lstart-Lend`) checked against the workspace after every message: missing files, lines past the end, quoted code that is not in the file line after line. Nothing outside the workspace is read, through a path or a link. The broken ones go into the next agent's prompt.
- The CLI: `init`, `new`, `post`, `turn`, `spar`, `status`, `check`, `stats`, `protocol`, with exit code 3 for "nothing to do now".
- `stats` over a folder of topics: accords, rounds, accords after one round.
- A skill for Claude Code to host a topic.
- Evals on a made-up shop, graded with ai-crashtest: 8 proposals built on a planted false fact and 5 sound ones, with replies that agree in other words proven to fail. Not recorded yet.

[Unreleased]: https://github.com/rbritta/ai-sparring/compare/v0.1.0...HEAD
[0.1.0]: https://github.com/rbritta/ai-sparring/releases/tag/v0.1.0
