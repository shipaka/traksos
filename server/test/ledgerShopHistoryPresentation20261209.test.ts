import {test} from 'node:test';
import assert from 'node:assert/strict';
import {requireMatchingRecord,requireMatchingLedgerCase,shopHistoryPage,shopHistoryRoute,shopNoticeRoute,confirmedCourierReceipt,receiptReadCurrent} from '../../web/src/screens/ledgerShopHistoryPresentation20261209.ts';
test('ledger readback and mutation acknowledgement cannot select a different record',()=>{
 assert.deepEqual(requireMatchingRecord('a',{id:'a'}),{id:'a'});
 assert.throws(()=>requireMatchingRecord('a',{id:'b'}),/другого запуска/);
 assert.throws(()=>requireMatchingLedgerCase('a',{paymentId:'b'}),/другого случая/);
});
test('shop history URL supports reload/back without inheriting unbounded page values',()=>{
 assert.equal(shopHistoryPage('#/shop/history?page=2'),2);
 for(const bad of ['-1','1.5','1001','Infinity','01','abc'])assert.equal(shopHistoryPage('#/shop/history?page='+bad),0);
 assert.equal(shopHistoryRoute('trailer-fixture',2),'shop/history/trailer-fixture?page=2');
 assert.equal(shopHistoryRoute(undefined,0),'shop/history');
});
test('exact shop notice uses existing scoped target, not a generic order or storefront',()=>{
 assert.equal(shopNoticeRoute('shop','shop-1'),'shop-notice/shop-1');
 assert.equal(shopNoticeRoute('general','shop-1'),null);
 assert.equal(shopNoticeRoute('shop','../admin'),null);
});
test('received evidence requires server status and timestamp; stale reads cannot enable confirmation',()=>{
 assert.equal(confirmedCourierReceipt({courierStatus:'received',courierReceivedAt:'2026-12-09T01:00:00Z'}),'2026-12-09T01:00:00.000Z');
 assert.equal(confirmedCourierReceipt({courierStatus:'code_verified',courierReceivedAt:'2026-12-09T01:00:00Z'}),null);
 assert.equal(confirmedCourierReceipt({courierStatus:'received',courierReceivedAt:'invalid'}),null);
 assert.equal(receiptReadCurrent({revision:1,token:'a'},{revision:2,token:'a'}),false);
 assert.equal(receiptReadCurrent({revision:1,token:'a'},{revision:1,token:'b'}),false);
 assert.equal(receiptReadCurrent({revision:1,token:'a'},{revision:1,token:'a'}),true);
});
