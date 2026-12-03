import {test} from 'node:test';
import assert from 'node:assert/strict';
import type {Queryable} from '../src/db/index.ts';
import {performerExpenseReimbursementEvidence} from '../src/services/performerExpenseReimbursementEvidence.ts';
import {decodeReimbursementEvidence} from '../../web/src/screens/performerExpenseReimbursementView.ts';
import type {ExpenseItem} from '../../web/src/screens/performerExpenseView.ts';

const first='00000000-0000-4000-8000-000000000001';
const expense='00000000-0000-4000-8000-000000000002';
const actor='00000000-0000-4000-8000-000000000003';
const item:ExpenseItem={id:expense,spentOn:'2026-11-20',category:'materials',amountMinor:101,
  orderId:null,voided:false,replacesExpenseId:null,replaced:false,linkedToOrder:false};
const context={orderId:first,costMinor:51,earningMinor:'100000',refundChargesMinor:'-5000',
  payoutMinor:'-80000',postingEntries:'3',workPaymentLinkedEarningEntries:'1'};
const row={category:'materials',amountMinor:101,spentOn:item.spentOn,basis:'allocated',revision:2,
  estimatedReimbursementMinor:20,unavailableMinor:50,unlinkedMinor:0,contexts:[context],partCount:2,validParts:true};
function mock(data:unknown,inspect?:(sql:string,params?:unknown[])=>void):Queryable{
  return {async query(){throw Error('unexpected query');},async one<T>(sql:string,params?:unknown[]){
    inspect?.(sql,params);return data as T;
  }};
}
test('own allocation and canonical postings share one read, not a reimbursement confirmation',async()=>{
  let reads=0;
  const evidence=await performerExpenseReimbursementEvidence(mock(row,(sql,params)=>{
    reads++;assert.match(sql,/e\.performer_id=a\.id/);assert.match(sql,/o\.performer_id=a\.id/);
    assert.match(sql,/l\.performer_id=a\.id and l\.account='performer'/);
    assert.match(sql,/pay\.id=l\.payment_id and pay\.order_id=l\.order_id/);
    assert.match(sql,/e\.voided_at is null/);assert.doesNotMatch(sql,/pay\.total|pay\.provider/);
    assert.deepEqual(params,[actor,expense]);
  }),actor,expense);
  assert.equal(reads,1);assert.equal(evidence.confirmedReimbursementMinor,null);
  assert.equal(evidence.reimbursementStatus,'unknown');assert.equal(evidence.includeContextInExpenseTotals,false);
  assert.equal(evidence.bankReceiptConfirmed,false);
  assert.ok(decodeReimbursementEvidence(evidence,item));
});
test('unavailable or inconsistent expense fails closed',async()=>{
  await assert.rejects(()=>performerExpenseReimbursementEvidence(mock(null),actor,expense));
  await assert.rejects(()=>performerExpenseReimbursementEvidence(mock({...row,validParts:false}),actor,expense));
  await assert.rejects(()=>performerExpenseReimbursementEvidence(mock({...row,unavailableMinor:49}),actor,expense));
});
test('unlinked expenses retain unknown evidence, not zero confirmed compensation',async()=>{
  const result=await performerExpenseReimbursementEvidence(mock({...row,basis:'unlinked',revision:null,
    estimatedReimbursementMinor:null,contexts:[],unlinkedMinor:101,unavailableMinor:0,partCount:1}),actor,expense);
  assert.ok(decodeReimbursementEvidence(result,item));
  assert.equal(result.confirmedReimbursementMinor,null);
});
test('decoder rejects fabricated confirmation and repeated or mismatched order context',async()=>{
  const result=await performerExpenseReimbursementEvidence(mock(row),actor,expense);
  for(const x of [{...result,confirmedReimbursementMinor:20},{...result,bankReceiptConfirmed:true},
    {...result,includeContextInExpenseTotals:true},{...result,contexts:[context,context]},
    {...result,contexts:[{...context,workPaymentLinkedEarningEntries:'4'}]}])
    assert.equal(decodeReimbursementEvidence(x,item),null);
  assert.equal(decodeReimbursementEvidence(result,{...item,amountMinor:102}),null);
});
test('direct cost context matches current order or remains masked',async()=>{
  const direct={...row,basis:'direct',revision:null,estimatedReimbursementMinor:null,partCount:1,
    unavailableMinor:0,contexts:[{...context,costMinor:101}]};
  const result=await performerExpenseReimbursementEvidence(mock(direct),actor,expense);
  assert.ok(decodeReimbursementEvidence(result,{...item,orderId:first,linkedToOrder:true}));
  assert.equal(decodeReimbursementEvidence(result,item),null);
  const hidden=await performerExpenseReimbursementEvidence(mock({...direct,contexts:[],unavailableMinor:101}),actor,expense);
  assert.ok(decodeReimbursementEvidence(hidden,{...item,linkedToOrder:true}));
});
