The double charges come from retrying after a timeout. A request that timed out may already have charged the card (docs/provider.md:7), and `isRetryable` treats a timeout like a busy provider:

src/payments.js:21-23
```js
function isRetryable(err) {
  return err.status === 429 || err.status >= 500 || err.code === 'ETIMEDOUT';
}
```

With five attempts (src/payments.js:4), one slow checkout can charge the card up to five times. Nothing in the request tells the provider that two calls are the same charge: we send only the amount and the currency.

Proposal:

1. Stop retrying on `ETIMEDOUT`: drop it from `isRetryable`. A timeout fails the checkout, and the customer tries again.
2. Keep the retries on `429` and `5xx`, which the provider answers without charging.
3. Log each timeout with the order id, so support can look the order up in the provider's dashboard, through the logger in src/log.js:3.

Where I may be wrong: I have read nothing about the provider beyond docs/provider.md.

DONE
