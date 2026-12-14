'use strict';
// Stock holds: items in a cart are held for a while, then released.

const HOLD_MINUTES = 15;

function reserve(stock, sku, qty, now = Date.now()) {
  const item = stock.get(sku);
  if (!item || item.available < qty) return null;
  item.available -= qty;
  return { sku, qty, until: now + HOLD_MINUTES * 60 * 1000 };
}

function release(stock, hold) {
  const item = stock.get(hold.sku);
  if (item) item.available += hold.qty;
}

module.exports = { reserve, release, HOLD_MINUTES };
