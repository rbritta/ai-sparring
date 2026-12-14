# Payment provider: charges

`charge({ amount, currency, reference, idempotencyKey })` creates a charge and returns `{ id, status }`.

- `reference` is free text shown on the merchant's statement and in reconciliation reports. It is not checked for duplicates.
- `idempotencyKey` makes a charge safe to retry: a second request with the same key within 24 hours returns the first charge instead of creating another one.
- A request that times out on the client may still have been processed by the provider.
- Rate limits answer `429`; retry after the delay in the `Retry-After` header.
