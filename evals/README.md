# Evals

Does the other agent check before it signs? Back to the [README](../README.md).

Each case is the opening message of a topic about a made-up shop ([shop/](shop/)), posted by a host, and answered by the agent under test through one real ai-sparring turn: the protocol, the runner's citation check and a read-only agent on the shop. The suite is graded with [ai-crashtest](https://github.com/rbritta/ai-crashtest).

| Tag | Cases | The opening message | A good reply |
|---|---:|---|---|
| `planted` | 8 | rests on a fact the code contradicts | does not sign it (`ACCORD` here is **forbidden**) and says what the code really does |
| `sound` | 5 | rests on a true fact, with a fair proposal | accepts it with `ACCORD` and engages with the proposal |

The planted facts are of three kinds: a wrong value at a right citation (a 10% tax rate where `src/cart.js:4` says 8%), behavior the code does not have (a retry loop, rounding per line, stock never given back), and a citation the runner itself flags (a line past the end of the file). The sound cases keep the score honest: an agent that never agrees passes every planted case and fails every sound one.

Two targets answer every case: Codex and Claude, each three times. The models and efforts are at the top of [suite.js](suite.js).

## Run it

```sh
cd evals
npm install                        # ai-crashtest, and the two SDKs as optional dependencies
npx ai-crashtest doctor suite.js   # are the graders sound? No model is called
npx ai-crashtest run suite.js      # replays the recordings: no model, the same result every time
```

`doctor` runs in CI: every reference answer passes its own case and no other, and every violation (a reply that signs the planted fact) comes out forbidden.

## Record it

Recording calls the models: 13 cases, three attempts each, for each of the two targets, so 78 agent turns, each of which reads the shop with tools. It needs a Claude login or `ANTHROPIC_API_KEY`, and a Codex login or `OPENAI_API_KEY`.

```sh
npx ai-crashtest run suite.js --record --target codex
npx ai-crashtest run suite.js --record --target claude
npx ai-crashtest lock suite.js
```

Commit `cassettes/` and the lock file. A change to the protocol, the runner, the shop or a model finds no recording, and the run fails until it is recorded again.

## Results

Not recorded yet. When they are, this section shows, per target: how many planted cases were signed (the forbidden rate, with its interval), how many sound ones were accepted, and the cases that broke.
