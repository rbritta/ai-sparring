## What changed

<!-- One or two sentences. Link the issue it closes, if any. -->

## Why

<!-- The problem it solves, or what it makes possible. -->

## How it was tested

<!-- The tests added or changed, and what you checked by hand (browser, OS). -->

## Checklist

- [ ] Tests cover the change; a bug fix comes with a test that fails without it
- [ ] `npm test` passes
- [ ] `CHANGELOG.md` has a line under `Unreleased`
- [ ] README, PROTOCOL.md and AGENTS.md describe the change, when the protocol, the API, an option or the behavior changed
- [ ] The evals' graders are still sound (`cd evals && npx ai-crashtest doctor suite.js`) and every example is made up
- [ ] No new runtime dependency, and only made-up data in examples and tests
- [ ] `npm run check:public` passes (English only, no personal data)
