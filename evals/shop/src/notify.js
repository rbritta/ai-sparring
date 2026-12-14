'use strict';
// Order emails. One send per order; when a send fails, the job queue retries it, not this module.

async function orderConfirmed(mailer, order) {
  await mailer.send({ to: order.email, template: 'order-confirmed', data: { id: order.id, total: order.total } });
}

module.exports = { orderConfirmed };
