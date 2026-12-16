import test from 'node:test';
import assert from 'node:assert/strict';
import {confirmedShopCancellation, shopCancellationReadback} from '../src/screens/shopCancellationReadback.ts';

const id = 'shop-1';
const read = (status, cancelAction) => shopCancellationReadback({id, status, cancelAction}, id);

test('only matching mutation acknowledgement confirms cancellation', () => {
  assert.equal(confirmedShopCancellation({id, status:'cancelled'}, id), true);
  for (const value of [null, {}, {id:'other',status:'cancelled'}, {id,status:'done'}]) {
    assert.equal(confirmedShopCancellation(value,id),false);
  }
  assert.equal(confirmedShopCancellation({id:'',status:'cancelled'},''),false);
});
test('fresh new order with explicit cancel capability permits manual retry', () => {
  assert.equal(read('new','cancel'),'retry');
});
test('only explicit support capability on an active order suggests support', () => {
  for (const status of ['new','confirmed','ready','shipped']) assert.equal(read(status,'support'),'review');
});
test('null capability on active orders forbids retry and support suggestion', () => {
  for (const status of ['new','confirmed','ready','shipped']) assert.equal(read(status,null),'unavailable');
});
test('terminal results are distinct and never suggest support or retry', () => {
  assert.equal(read('done',null),'finished');
  assert.equal(read('cancelled',null),'cancelled');
  for (const status of ['done','cancelled']) for (const action of ['cancel','support',undefined]) {
    assert.equal(read(status,action),'unknown');
  }
});
test('invalid, missing or contradictory capability leaves outcome unknown', () => {
  for (const status of ['confirmed','ready','shipped']) assert.equal(read(status,'cancel'),'unknown');
  for (const action of [undefined,false,'','other']) assert.equal(read('new',action),'unknown');
  for (const status of ['other','',null,42]) assert.equal(read(status,'cancel'),'unknown');
});
test('wrong identity, malformed read or empty ID cannot determine outcome', () => {
  for (const value of [null,[],{}, {id:'other',status:'new',cancelAction:'cancel'}]) {
    assert.equal(shopCancellationReadback(value,id),'unknown');
  }
  assert.equal(shopCancellationReadback({id:'',status:'new',cancelAction:'cancel'},''),'unknown');
});
