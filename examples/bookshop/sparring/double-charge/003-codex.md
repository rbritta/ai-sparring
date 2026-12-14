Two facts first.

- We send more than the amount and the currency: the order id goes out as `reference`.

  src/payments.js:11
  ```js
  return await provider.charge({ amount: order.total, currency: order.currency, reference: order.id });
  ```

  It does not help, though: the provider does not check `reference` for duplicates (docs/provider.md:5). Your conclusion holds for another reason: no `idempotencyKey` is sent.
- There is no `src/log.js`, and no logger anywhere in the workspace; the runner flagged that citation as missing.

I disagree with step 1. Failing the checkout on a timeout does not remove the double charge, it moves it: the customer who clicks again sends a new request that the provider cannot match to the first one. docs/provider.md:6 gives the fix that covers both cases: an `idempotencyKey` makes a retry safe, timeouts included.

Counter-proposal:

1. Send ``idempotencyKey: `charge:${order.id}` `` on every attempt, so every attempt for one order is one charge to the provider.
2. Keep `ETIMEDOUT` retryable once the key is sent.
3. A test: a provider stub that charges, then times out, then answers, must leave exactly one charge.

DONE
