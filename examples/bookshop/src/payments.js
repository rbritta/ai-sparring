'use strict';
// Charges an order through the payment provider, retrying while the provider is busy.

const MAX_ATTEMPTS = 5;
const BASE_DELAY_MS = 200;

async function charge(provider, order, { sleep = defaultSleep } = {}) {
  let lastError;
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    try {
      return await provider.charge({ amount: order.total, currency: order.currency, reference: order.id });
    } catch (err) {
      lastError = err;
      if (!isRetryable(err) || attempt === MAX_ATTEMPTS) break;
      await sleep(BASE_DELAY_MS * 2 ** (attempt - 1));
    }
  }
  throw lastError;
}

function isRetryable(err) {
  return err.status === 429 || err.status >= 500 || err.code === 'ETIMEDOUT';
}

const defaultSleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

module.exports = { charge, isRetryable, MAX_ATTEMPTS };
