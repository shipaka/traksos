import test from 'node:test';
import assert from 'node:assert/strict';
import {decodePeriodResult,decodeOrderPage,periodLabel,referenceQuery} from '../../web/src/screens/performerPeriodPresentation20261209.ts';
const movements={earnings:'9007199254740993123',payouts:'-10',adjustments:'0',refundCharges:'0',points:'0',legacyCashCommission:'0',legacyCashCommissionPaid:'0',other:'0',net:'9007199254740993113',entries:'2',otherEntries:'0'};
const report={fromDate:'2026-11-01',untilDate:'2026-12-01',timeZone:'Europe/Moscow',currency:'RUB',bankReceiptConfirmed:false,expenseCoverage:'unknown',movements};
const q='fromDate=2026-11-01&untilDate=2026-12-01';
test('exact dates and exact decimal strings; malformed response rejected',()=>{
 const r=decodePeriodResult(report,q);assert.ok('movements' in r);if('movements' in r)assert.equal(r.movements.earnings,movements.earnings);
 assert.throws(()=>decodePeriodResult({...report,fromDate:'2026-10-01'},q));
 assert.throws(()=>decodePeriodResult({...report,movements:undefined},q));
 assert.throws(()=>decodePeriodResult({...report,movements:{...movements,net:100}},q));
});
test('comparison validates both periods and overlap; inclusive labels and query',()=>{
 const ref={...report,fromDate:'2026-10-01',untilDate:'2026-11-01'};
 const cq=q+'&referenceFromDate=2026-10-01&referenceUntilDate=2026-11-01';
 assert.ok('reference' in decodePeriodResult({current:report,reference:ref,periodsOverlap:false},cq));
 assert.throws(()=>decodePeriodResult({current:report,reference:ref,periodsOverlap:true},cq));
 assert.throws(()=>decodePeriodResult({current:report,reference:report,periodsOverlap:false},cq));
 assert.equal(referenceQuery(cq),'fromDate=2026-10-01&untilDate=2026-11-01');
 assert.match(periodLabel(report),/01.11.2026 — 30.11.2026.*30$/);
});
test('order page preserves explicit unallocated and rejects wrong scope or cursor',()=>{
 const id='00000000-0000-0000-0000-000000000001';
 const page={...report,totalOrderGroups:'1',unallocated:{...movements,orderId:null},groups:[{...movements,orderId:id}],nextAfterOrderId:null};
 assert.equal(decodeOrderPage(page,q).groups[0].orderId,id);
 assert.throws(()=>decodeOrderPage({...page,nextAfterOrderId:id},q));
 assert.throws(()=>decodeOrderPage({...page,groups:[...page.groups,...page.groups]},q));
 assert.throws(()=>decodeOrderPage(page,q+'&afterOrderId='+id));
 assert.throws(()=>decodeOrderPage({...page,untilDate:'2026-12-02'},q));
});

test('ledger receipt rejects contradictory exact sums and counts',()=>{
 for(const patch of [{net:'9007199254740993112'},{otherEntries:'3'},{entries:'0'},
   {other:'1',net:'9007199254740993114'}])
   assert.throws(()=>decodePeriodResult({...report,movements:{...movements,...patch}},q));
 const empty={...movements,earnings:'0',payouts:'0',net:'0',entries:'0'};
 assert.doesNotThrow(()=>decodePeriodResult({...report,movements:empty},q));
 assert.throws(()=>decodePeriodResult({...report,movements:{...empty,earnings:'1',payouts:'-1'}},q));
 const other={...movements,other:'1',otherEntries:'1',net:'9007199254740993114'};
 assert.doesNotThrow(()=>decodePeriodResult({...report,movements:other},q));
});
test('order page rejects contradictory group counts and empty groups',()=>{
 const groups=Array.from({length:20},(_,i)=>({...movements,orderId:'00000000-0000-0000-0000-'+String(i+1).padStart(12,'0')}));
 const page={...report,totalOrderGroups:'21',groups,unallocated:null,nextAfterOrderId:groups[19].orderId};
 assert.doesNotThrow(()=>decodeOrderPage(page,q));
 assert.throws(()=>decodeOrderPage({...page,totalOrderGroups:'20'},q));
 assert.throws(()=>decodeOrderPage({...page,totalOrderGroups:'19',nextAfterOrderId:null},q));
 const empty={...movements,earnings:'0',payouts:'0',net:'0',entries:'0'};
 assert.throws(()=>decodeOrderPage({...page,groups:[{...empty,orderId:groups[0].orderId}],nextAfterOrderId:null},q));
 assert.throws(()=>decodeOrderPage({...page,unallocated:{...empty,orderId:null}},q));
});
