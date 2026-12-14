'use strict';
// The cart total: item prices, a discount code, tax on the discounted amount, rounded once at the end.

const TAX_RATE = 0.08;
const CODES = { SPRING10: 0.1, STAFF25: 0.25 };

function subtotal(items) {
  return items.reduce((sum, item) => sum + item.price * item.qty, 0);
}

function total(items, code) {
  const discount = CODES[code] || 0;
  const discounted = subtotal(items) * (1 - discount);
  return Math.round(discounted * (1 + TAX_RATE) * 100) / 100;
}

module.exports = { total, subtotal, TAX_RATE, CODES };
