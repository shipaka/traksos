import {test} from 'node:test';
import assert from 'node:assert/strict';
import type {Queryable} from '../src/db/index.ts';
import {performerExpenseReconciliation} from '../src/services/performerExpenseReconciliation.ts';
import {decodeExpenseReconciliation,reconciliationAmount} from '../../web/src/screens/performerExpenseReconciliationView.ts';

const period={fromDate:'2026-11-01',untilDate:'2026-12-01'};
const first='00000000-0000-4000-8000-000000000001';
const second='00000000-0000-4000-8000-000000000002';
const actor='00000000-0000-4000-8000-000000000003';
const amounts={earningsMinor:'10000',earningEntries:'2',refundChargesMinor:'-500',
  adjustmentsMinor:'200',payoutsMinor:'-6000',ledgerEntries:'5',expenseMinor:'3000',expenseEntries:'1'};
const group={...amounts,bucket:'order',orderId:first};
const meta={...period,version:1,timeZone:'Europe/Moscow',currency:'RUB',basis:'posting_date_and_expense_date',
  expenseCoverage:'self_reported_partial',bankReceiptConfirmed:false,profitConfirmed:false};
const projected={...amounts,earningsLessKnownExpensesMinor:'7000'};
const page={...meta,totals:projected,groups:[{...group,earningsLessKnownExpensesMinor:'7000'}],
  unlinked:null,unavailable:null,totalOrders:'1',nextAfterOrderId:null};

test('reconciliation takes one live scoped snapshot and keeps signed movements separate',async()=>{
  let calls=0;
  const db:Queryable={async query(){throw Error('unexpected query');},async one<T>(sql:string,params?:unknown[]){
    calls++;
    assert.match(sql,/l\.performer_id=a\.id/);assert.match(sql,/e\.performer_id=a\.id/);
    assert.match(sql,/e\.voided_at is null/);assert.match(sql,/o\.performer_id=a\.id/);
    assert.match(sql,/union all/);assert.match(sql,/delete_requested_at is null/);
    assert.deepEqual(params,[actor,period.fromDate,period.untilDate,null,31]);
    return {groups:[group],totals:amounts,unlinked:null,unavailable:null,totalOrders:'1'} as unknown as T;
  }};
  const result=await performerExpenseReconciliation(db,actor,period);
  assert.deepEqual(result,page);assert.equal(calls,1);
  assert.ok(decodeExpenseReconciliation(result,period,null));
});
test('reconciliation denies missing actor and invalid query range before SQL',async()=>{
  let calls=0;
  const db:Queryable={async query(){throw Error('unexpected query');},async one(){calls++;return null;}};
  await assert.rejects(()=>performerExpenseReconciliation(db,actor,{...period,fromDate:'2026-02-30'}));
  await assert.rejects(()=>performerExpenseReconciliation(db,actor,period,null,51));
  assert.equal(calls,0);
  await assert.rejects(()=>performerExpenseReconciliation(db,actor,period));assert.equal(calls,1);
});
test('decoder never treats missing costs or earnings as a known difference',()=>{
  const missing={...projected,expenseMinor:null,expenseEntries:'0',earningsLessKnownExpensesMinor:null};
  assert.ok(decodeExpenseReconciliation({...page,totals:missing,groups:[{...missing,bucket:'order',orderId:first}]},period,null));
  assert.equal(decodeExpenseReconciliation({...page,totals:{...missing,earningsLessKnownExpensesMinor:'10000'}},period,null),null);
  const costOnly={...projected,earningsMinor:'0',earningEntries:'0',ledgerEntries:'0',
    refundChargesMinor:'0',adjustmentsMinor:'0',payoutsMinor:'0',earningsLessKnownExpensesMinor:null};
  assert.ok(decodeExpenseReconciliation({...page,totals:costOnly,groups:[{...costOnly,bucket:'order',orderId:first}]},period,null));
});
test('decoder rejects arithmetic errors, duplicate groups and foreign-link disclosure',()=>{
  assert.equal(decodeExpenseReconciliation({...page,totals:{...projected,earningsLessKnownExpensesMinor:'6999'}},period,null),null);
  assert.equal(decodeExpenseReconciliation({...page,groups:[page.groups[0],page.groups[0]]},period,null),null);
  assert.equal(decodeExpenseReconciliation({...page,unavailable:{...projected,bucket:'unavailable',orderId:second}},period,null),null);
  assert.equal(decodeExpenseReconciliation({...page,totalOrders:'2'},period,null),null);
  assert.equal(decodeExpenseReconciliation({...page,profitConfirmed:true},period,null),null);
});
test('decoder verifies cursor and formats signed exact minor units without rounding',()=>{
  const partial={...page,totalOrders:'2',nextAfterOrderId:first};
  assert.ok(decodeExpenseReconciliation(partial,period,null,1));
  assert.equal(decodeExpenseReconciliation({...partial,nextAfterOrderId:second},period,null,1),null);
  assert.equal(decodeExpenseReconciliation(partial,period,first,1),null);
  assert.equal(reconciliationAmount('-5'),'−0,05 ₽');
  assert.equal(reconciliationAmount('9007199254740993'),'90071992547409,93 ₽');
  assert.equal(reconciliationAmount(null),'Нет данных');
});
