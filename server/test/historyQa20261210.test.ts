import test from 'node:test';
import assert from 'node:assert/strict';
import {normalizedOrderNumber,vehicleHistoryKey,invoiceState,invoiceDraft,restoredCursors,restoredPage,readEntry} from '../../web/src/screens/historyQa20261210.ts';
test('exact order lookup accepts copied number, rejects invalid integer',()=>{
  assert.equal(normalizedOrderNumber(' № 84931 '),'84931');
  assert.equal(normalizedOrderNumber('2147483648'),null);
  assert.equal(normalizedOrderNumber('12.3'),null);
  assert.equal(normalizedOrderNumber('№'),null);
  assert.equal(normalizedOrderNumber(''), '');
});
test('unlinked jobs never combine by brand or owner',()=>{
  assert.notEqual(vehicleHistoryKey({id:'a'}),vehicleHistoryKey({id:'b'}));
  assert.equal(vehicleHistoryKey({id:'a',vehicle_id:'v'}),vehicleHistoryKey({id:'b',vehicle_id:'v'}));
});
test('return state is scoped to account session and route, not financial data',()=>{
  const state={qa16Return:{scope:'a:1',route:'#/base/money',values:{filter:'disputed'}}};
  assert.deepEqual(readEntry(state,'a:1','#/base/money'),{filter:'disputed'});
  assert.deepEqual(readEntry(state,'a:2','#/base/money'),{});
  assert.deepEqual(readEntry(state,'a:1','#/work/jobs'),{});
  assert.equal(restoredPage(-1),1);assert.equal(restoredPage(2),2);
  assert.deepEqual(restoredCursors([null,'bad']),[null]);
  assert.deepEqual(restoredCursors([null,'12345678-1234-1234-1234-123456789abc']),[null,'12345678-1234-1234-1234-123456789abc']);
});
test('invoice context is only an editable draft with bounded numeric reference',()=>{
  assert.equal(invoiceDraft('511'),'Вопрос по счёту СТО №511.\n');
  assert.equal(invoiceDraft('511<script>'),'');
  assert.equal(invoiceState('disputed'),'disputed');
  assert.equal(invoiceState('anything'),'all');
});
