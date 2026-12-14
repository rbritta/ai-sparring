# Contributing to ai-sparring

Thanks for helping. Bug reports, fixes, new agents and new eval cases are all welcome. For a large change, open an issue first so we can agree on the shape before you write the code.

## Set up

You need Node 22 or newer. There is nothing to install: the package has no dependencies, runtime or dev. The two tools not kept in the repository are fetched with npx at a pinned version: TypeScript, which `npm run test:types` uses to compile the documented examples against `index.d.ts`, and ESLint, which `npm run lint` runs with the rules in `eslint.config.mjs`.

```sh
git clone https://github.com/rbritta/ai-sparring.git
cd ai-sparring
npm test
```

## Run the tests

```sh
npm test                # everything, offline, in a few seconds
npm run test:coverage   # the same, with a coverage summary of src/
npm run test:types      # index.d.ts against the documented examples (fetches TypeScript)
npm run lint            # ESLint's recommended rules (fetches ESLint)
npm run check:public    # the publication guard, as CI runs it
```

The tests never call a model and never touch the network: `test/helpers.js` replaces `fetch` with one that throws, the agents in the tests are functions or small node scripts, and the SDK adapters get fake modules. They write only to temp folders.

The evals are a separate project in `evals/`, with their own dependencies: see [evals/README.md](evals/README.md). `npx ai-crashtest doctor suite.js` there needs no model; recording does.

## The publication guard

`npm run check:public` reads every file git would publish, the file paths and the commit messages, and fails on anything that is not English or that looks like personal data: accented letters, common Portuguese words, drive-letter paths, email addresses outside the reserved example domains, and phone, card, SSN, CPF or IBAN numbers other than the documented test values. Keep examples made up: people at `example.com`, a bookshop and a shop that do not exist.

It also reads an optional private word list that is never committed: `.local/private-words.txt` (ignored by git), or the file `SPARRING_PRIVATE_WORDS` names.

## Commits

One logical change per commit, with a message that says in plain English what changed and why it matters, in one short line (more below it when needed). A release commit starts with the version, as in `0.2.0: ...`.

## Pull requests

A pull request needs:

- tests for the new behavior, and, for a bug fix, a test that fails without the fix;
- `npm test`, `npm run test:types`, `npm run lint` and `npm run check:public` passing;
- a line in `CHANGELOG.md` under `Unreleased`;
- the README, `PROTOCOL.md`, `AGENTS.md`, `docs/` and `index.d.ts` updated when the protocol, the API, the CLI or the behavior change;
- no dependency.

[AGENTS.md](AGENTS.md) lists the invariants the code keeps (agents only read, a message is never overwritten, a failure writes nothing); they apply to people too.

## Releases

For maintainers: move the `Unreleased` notes into a new dated section of `CHANGELOG.md`, bump `version` in `package.json`, commit, then tag `vX.Y.Z` and push the tag. `release.yml` runs the tests and the guard, and creates the GitHub Release with that section as its notes and the `npm pack` tarball attached, with a signed build provenance attestation of the tarball. It publishes to npm only when the repository variable `NPM_PUBLISH` is `true` (trusted publishing, no token).
