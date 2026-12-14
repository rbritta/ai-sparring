# Examples

## bookshop

A made-up bookshop backend ([src/payments.js](bookshop/src/payments.js), [docs/provider.md](bookshop/docs/provider.md)) and one topic about it, [double-charge](bookshop/sparring/double-charge/): two customers were charged twice after a provider timeout, and Claude and Codex settle the fix in five messages.

The conversation was written by hand to show the format: a citation the runner flags (`src/log.js:3`, a file that does not exist), a wrong reading of a right citation that the other agent corrects, a quote checked against the file, a counter-proposal, an assumption marked as one, and an accord. It was not produced by the models; what the models answer is for the [evals](../evals/README.md) to show, once they are recorded.

```sh
npx ai-sparring status examples/bookshop/sparring/double-charge
npx ai-sparring check examples/bookshop/sparring/double-charge     # exit 1: one broken citation, on purpose
npx ai-sparring protocol examples/bookshop/sparring/double-charge  # the rules these agents would read
```
