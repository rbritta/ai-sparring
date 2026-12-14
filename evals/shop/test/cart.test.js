'use strict';
const assert = require('node:assert');
const { total } = require('../src/cart');

assert.equal(total([{ price: 10, qty: 2 }]), 21.6);
