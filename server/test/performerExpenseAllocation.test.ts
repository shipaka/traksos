import {test} from 'node:test';
import assert from 'node:assert/strict';
import type {Queryable} from '../src/db/index.ts';
import {allocateExpenseMinor,previewExpenseAllocation,type AllocationInput} from '../src/services/performerExpenseAllocation.ts';
import {allocationRequest,decodeAllocationPreview} from '../../web/src/screens/performerExpenseAllocationView.ts';
import type {ExpenseItem} from '../../web/src/screens/performerExpenseView.ts';

const first='00000000-0000-4000-8000-000000000001';
const second='00000000-0000-4000-8000-000000000002';
const expense='00000000-0000-4000-8000-000000000003';
const actor='00000000-0000-4000-8000-000000000004';
const targets=[{orderId:first,weight:1},{orderId:second,weight:1}];
const input:AllocationInput={expenseId:expense,expectedAmountMinor:101,expectedSpentOn:'2026-11-20',
  purpose:'tool',expectedReimbursementMinor:20,targets};
const item:ExpenseItem={id:expense,spentOn:input.expectedSpentOn,category:'other',amountMinor:101,
  orderId:null,voided:false,replacesExpenseId:null,replaced:false,linkedToOrder:false};
const options=targets.map(t=>({id:t.orderId,createdOn:'2026-11-20'}));

test('equal and weighted allocation conserves every minor unit with stable ties',()=>{
  assert.deepEqual(allocateExpenseMinor(101,targets),[{...targets[0],amountMinor:51},{...targets[1],amountMinor:50}]);
  assert.deepEqual(allocateExpenseMinor(101,[...targets].reverse()),allocateExpenseMinor(101,targets));
  const weighted=[targets[0],{...targets[1],weight:3}];
  assert.deepEqual(allocateExpenseMinor(101,weighted).map(t=>t.amountMinor),[25,76]);
  assert.equal(allocateExpenseMinor(1,weighted).reduce((n,t)=>n+t.amountMinor,0),1);
  assert.equal(allocateExpenseMinor(2147483647,weighted).reduce((n,t)=>n+t.amountMinor,0),2147483647);
});
test('allocation rejects duplicate orders, invalid weights and invalid source amount',()=>{
  assert.throws(()=>allocateExpenseMinor(101,[targets[0],targets[0]]));
  assert.throws(()=>allocateExpenseMinor(101,[targets[0],{...targets[1],weight:0}]));
  assert.throws(()=>allocateExpenseMinor(101,[targets[0],{...targets[1],weight:1.5}]));
  assert.throws(()=>allocateExpenseMinor(0,targets));
  assert.throws(()=>allocateExpenseMinor(101,[targets[0]]));
});
function source(eligible:string[],amountMinor=101){
  return {amountMinor,spentOn:input.expectedSpentOn,eligible};
}
test('preview reads canonical source and all assigned targets in one statement without writes',async()=>{
  let reads=0;
  const db:Queryable={async query(){throw Error('unexpected query');},async one<T>(sql:string,params?:unknown[]){
    reads++;assert.match(sql,/e\.performer_id=a\.id/);assert.match(sql,/o\.performer_id=a\.id/);
    assert.match(sql,/e\.voided_at is null and e\.order_id is null/);assert.match(sql,/delete_requested_at is null/);
    assert.deepEqual(params,[actor,expense,[first,second]]);
    return source([first,second]) as unknown as T;
  }};
  const result=await previewExpenseAllocation(db,actor,input);
  assert.equal(reads,1);assert.equal(result.saved,false);assert.equal(result.changesLedger,false);
  assert.equal(result.expectedReimbursementMinor,20);assert.equal(result.reimbursementConfirmed,false);
  assert.ok(decodeAllocationPreview(result,input));
});
test('preview denies missing or stale source, unavailable targets and excessive reimbursement',async()=>{
  const mock=(row:ReturnType<typeof source>|null):Queryable=>({async query(){throw Error('unexpected');},
    async one<T>(){return row as unknown as T|null;}});
  await assert.rejects(()=>previewExpenseAllocation(mock(null),actor,input));
  await assert.rejects(()=>previewExpenseAllocation(mock(source([first])),actor,input));
  await assert.rejects(()=>previewExpenseAllocation(mock(source([first,second],102)),actor,input));
  await assert.rejects(()=>previewExpenseAllocation(mock(source([first,second])),actor,{...input,expectedReimbursementMinor:102}));
});
test('draft accepts only explicit currently listed orders and active unlinked expenses',()=>{
  assert.deepEqual(allocationRequest(item,'tool','0.20',targets,options),input);
  assert.equal(allocationRequest({...item,linkedToOrder:true},'tool','0.20',targets,options),null);
  assert.equal(allocationRequest({...item,voided:true},'tool','0.20',targets,options),null);
  assert.equal(allocationRequest(item,'tool','2.00',targets,options),null);
  assert.equal(allocationRequest(item,'tool','0.20',targets,[options[0]!]),null);
});
test('decoder rejects fake persistence, changed estimates and swapped rounding',async()=>{
  const db:Queryable={async query(){throw Error('unexpected');},async one<T>(){return source([first,second]) as unknown as T;}};
  const result=await previewExpenseAllocation(db,actor,input);
  assert.equal(decodeAllocationPreview({...result,saved:true},input),null);
  assert.equal(decodeAllocationPreview({...result,reimbursementConfirmed:true},input),null);
  assert.equal(decodeAllocationPreview({...result,expectedReimbursementMinor:21},input),null);
  assert.equal(decodeAllocationPreview({...result,allocations:[{...targets[0],amountMinor:50},{...targets[1],amountMinor:51}]},input),null);
});
