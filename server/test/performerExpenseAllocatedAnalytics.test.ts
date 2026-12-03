import {test} from 'node:test';
import assert from 'node:assert/strict';
import type {Queryable} from '../src/db/index.ts';
import {performerExpenseReconciliation} from '../src/services/performerExpenseReconciliation.ts';
import {decodeAllocationHistory,cancelAllocationCommand,confirmsAllocationCancel,decodeAllocatedReconciliation} from '../../web/src/screens/performerExpenseAllocationHistoryView.ts';

const first='00000000-0000-4000-8000-000000000001';
const second='00000000-0000-4000-8000-000000000002';
const expense='00000000-0000-4000-8000-000000000003';
const actor='00000000-0000-4000-8000-000000000004';
const req='00000000-0000-4000-8000-000000000005';
const period={fromDate:'2026-11-01',untilDate:'2026-12-01'};
const empty={earningsMinor:'0',earningEntries:'0',refundChargesMinor:'0',adjustmentsMinor:'0',
  payoutsMinor:'0',ledgerEntries:'0'};
const group=(orderId:string|null,expenseMinor:string)=>({...empty,bucket:orderId?'order':'unavailable',orderId,
  expenseMinor,expenseEntries:'1'});
const totals={...empty,expenseMinor:'101',expenseEntries:'2'};
const snapshot={groups:[group(first,'51')],unavailable:group(null,'50'),unlinked:null,totals,totalOrders:'1',
  actualExpenseEntries:'1',actualExpenseMinor:'101',invalidAllocations:'0'};
function mock(row:unknown,inspect?:(sql:string)=>void):Queryable{
  return {async query(){throw Error('unexpected query');},async one<T>(sql:string){inspect?.(sql);return row as T;}};
}
test('candidate analytics replaces one expense with shares and keeps original count separate',async()=>{
  const result=await performerExpenseReconciliation(mock(snapshot,sql=>{
    assert.match(sql,/order by v\.revision desc limit 1/);
    assert.match(sql,/where action is distinct from 'save'/);
    assert.match(sql,/from expanded_parts where amount_minor>0/);
    assert.match(sql,/o\.performer_id=a\.id/);
    assert.match(sql,/from source_costs/);
  }),actor,period,null,30,true);
  assert.equal(result.totals.expenseMinor,'101');assert.equal(result.actualExpenseEntries,'1');
  assert.equal(result.totals.expenseEntries,'2');assert.equal(result.unavailable?.orderId,null);
  assert.equal(decodeAllocatedReconciliation(result,period,null)?.actualExpenseEntries,'1');
});
test('candidate denies corrupt allocations and any nonconserved source total',async()=>{
  for(const row of [{...snapshot,invalidAllocations:'1'},{...snapshot,actualExpenseMinor:'102'},{...snapshot,actualExpenseEntries:'3'}])
    await assert.rejects(()=>performerExpenseReconciliation(mock(row),actor,period,null,30,true));
});
test('ordinary analytics does not reference inactive candidate schema',async()=>{
  const result=await performerExpenseReconciliation(mock(snapshot,sql=>{
    assert.doesNotMatch(sql,/performer_expense_allocation_versions/);
  }),actor,period);
  assert.equal(result.allocationBasis,undefined);
});
const saved={expenseId:expense,revision:1,action:'save',purpose:'tool',sourceAmountMinor:101,
  sourceSpentOn:'2026-11-20',expectedReimbursementMinor:20,allocations:[
    {orderId:first,available:true,weight:1,amountMinor:51},
    {orderId:null,available:false,weight:1,amountMinor:50}]};
const history={version:1,expenseId:expense,sourceActive:true,currentRevision:1,effective:true,items:[saved],
  nextBeforeRevision:null,changesExpenseTotal:false,changesLedger:false,reimbursementConfirmed:false};
test('history decodes masked historical shares and rejects leaks or wrong totals',()=>{
  assert.deepEqual(decodeAllocationHistory(history,expense,null)?.items,[saved]);
  assert.equal(decodeAllocationHistory({...history,items:[{...saved,allocations:[saved.allocations[0],{...saved.allocations[1],orderId:second}]}]},expense,null),null);
  assert.equal(decodeAllocationHistory({...history,items:[{...saved,sourceAmountMinor:100}]},expense,null),null);
  assert.equal(decodeAllocationHistory({...history,effective:false},expense,null),null);
});
test('cancel uses current revision and confirms only exact immutable receipt',()=>{
  const h=decodeAllocationHistory(history,expense,null)!;
  const command=cancelAllocationCommand(h,req)!;
  assert.equal(command.expectedRevision,1);assert.equal(cancelAllocationCommand({...h,effective:false},req),null);
  const ack={version:1,expenseId:expense,revision:2,action:'cancel',recorded:true,
    changesExpenseTotal:false,changesLedger:false,reimbursementConfirmed:false};
  assert.equal(confirmsAllocationCancel(ack,command),true);
  assert.equal(confirmsAllocationCancel({...ack,revision:3},command),false);
  assert.equal(confirmsAllocationCancel({...ack,changesLedger:true},command),false);
});
