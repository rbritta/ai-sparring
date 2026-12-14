Both facts are right: `reference` is sent (src/payments.js:11) and is not checked for duplicates (docs/provider.md:5), and there is no logger to call. I withdraw step 3 as I wrote it.

I withdraw step 1 too. The second click settles it: without a key, failing fast hands the double charge to the customer instead of removing it.

One point to make explicit in your step 1: the key comes from the order alone and never from the attempt number, so a retry and a second click on the same order send the same key. The provider keeps a key for 24 hours (docs/provider.md:6), so an order paid a day later is a new charge.

Assumption: orders expire long before 24 hours; I found no expiry in the workspace.

Revised proposal:

1. ``idempotencyKey: `charge:${order.id}` `` on every attempt.
2. `ETIMEDOUT` stays retryable.
3. Your test, and a second one: a second click on the same order after the retries failed leaves one charge.

DONE
