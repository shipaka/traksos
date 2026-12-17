import test from 'node:test';
import assert from 'node:assert/strict';
import { confirmsShopCheckout } from '../src/shopCheckoutAcknowledgement.ts';

const a = '11111111-1111-4111-8111-111111111111';
const b = '22222222-2222-4222-8222-222222222222';
const c = '33333333-3333-4333-8333-333333333333';
const request = { items: [{ productId: a, qty: 2 }, { productId: b, qty: 1 }], delivery: 'pickup', payment: 'on_receipt', orderId: null, vehicleId: null, garageTrailerId: null };
const response = { ...request, id: c, status: 'new', items: [{ productId: b, qty: 1, price: 250 }, { productId: a, qty: 2, price: 500 }] };

test('exact order confirms even when server reorders rows and recalculates prices', () => {
  assert.equal(confirmsShopCheckout(response, request), true);
});
test('truthy but malformed responses do not confirm', () => {
  for (const value of [true, {}, [], 'ok', null, { ...response, id: 'invalid' }, { ...response, status: 'cancelled' }]) {
    assert.equal(confirmsShopCheckout(value, request), false);
  }
});
test('different or missing quantities or products do not confirm', () => {
  for (const items of [[], [response.items[0]], [{ productId: a, qty: 1 }, response.items[0]], [{ productId: c, qty: 2 }, response.items[0]], [{ productId: a, qty: '2' }, response.items[0]]]) {
    assert.equal(confirmsShopCheckout({ ...response, items }, request), false);
  }
});
test('duplicate and excessive rows fail closed', () => {
  assert.equal(confirmsShopCheckout({ ...response, items: [{ productId: a, qty: 1 }, { productId: a, qty: 1 }, response.items[0]] }, request), false);
  assert.equal(confirmsShopCheckout({ ...response, items: [{ productId: a, qty: 100 }, response.items[0]] }, request), false);
});
test('delivery, payment and asset mismatch do not confirm', () => {
  for (const change of [{ delivery: 'delivery' }, { payment: 'invoice' }, { vehicleId: a }, { garageTrailerId: b }, { orderId: c }]) {
    assert.equal(confirmsShopCheckout({ ...response, ...change }, request), false);
  }
});
test('master delivery requires the exact linked repair order', () => {
  const master = { ...request, delivery: 'master', orderId: a };
  assert.equal(confirmsShopCheckout({ ...response, delivery: 'master', orderId: a }, master), true);
  assert.equal(confirmsShopCheckout({ ...response, delivery: 'master', orderId: b }, master), false);
});
test('server ignores leftover repair link for pickup', () => {
  assert.equal(confirmsShopCheckout(response, { ...request, orderId: a }), true);
});
