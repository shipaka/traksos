import {test} from 'node:test';
import assert from 'node:assert/strict';
import {allocationCapability,makeAllocationSave,confirmsAllocationCommand,pendingAllocation,retainAllocation,beginAllocation,endAllocation,clearForeignAllocation} from '../../web/src/screens/performerExpenseAllocationCommand.ts';
import type {AllocationRequest,AllocationPreview} from '../../web/src/screens/performerExpenseAllocationView.ts';
import type {AllocationHistory} from '../../web/src/screens/performerExpenseAllocationHistoryView.ts';

const first='00000000-0000-4000-8000-000000000001';
const second='00000000-0000-4000-8000-000000000002';
const expense='00000000-0000-4000-8000-000000000003';
const req='00000000-0000-4000-8000-000000000004';
const request:AllocationRequest={expenseId:expense,expectedAmountMinor:101,expectedSpentOn:'2026-11-20',
  purpose:'tool',expectedReimbursementMinor:20,targets:[{orderId:first,weight:1},{orderId:second,weight:1}]};
const preview:AllocationPreview={sourceAmountMinor:101,expectedReimbursementMinor:20,allocations:[
  {orderId:first,weight:1,amountMinor:51},{orderId:second,weight:1,amountMinor:50}]};
const history:AllocationHistory={expenseId:expense,sourceActive:true,currentRevision:0,effective:false,items:[],nextBeforeRevision:null};
test('allocation capability needs exact affirmative server version',()=>{
  const ready={enabled:true,version:1,mode:'versioned_allocation',reimbursementConfirmed:false};
  assert.equal(allocationCapability(ready),true);
  for(const raw of [null,{...ready,enabled:false},{...ready,version:2},{...ready,reimbursementConfirmed:true}])
    assert.equal(allocationCapability(raw),false);
});
test('save command is bound to preview and current source revision',()=>{
  const c=makeAllocationSave(request,preview,history,req)!;
  assert.equal(c.expectedRevision,0);assert.equal(c.action,'save');
  assert.equal(makeAllocationSave(request,preview,{...history,sourceActive:false},req),null);
  assert.equal(makeAllocationSave(request,{...preview,sourceAmountMinor:102},history,req),null);
  assert.equal(makeAllocationSave(request,preview,{...history,currentRevision:2147483647},req),null);
  assert.equal(makeAllocationSave(request,preview,{...history,currentRevision:2},req)?.expectedRevision,2);
});
test('receipt does not claim settlement and must match exact revision',()=>{
  const c=makeAllocationSave(request,preview,history,req)!;
  const ack={version:1,expenseId:expense,revision:1,action:'save',recorded:true,
    changesExpenseTotal:false,changesLedger:false,reimbursementConfirmed:false};
  assert.equal(confirmsAllocationCommand(ack,c),true);
  assert.equal(confirmsAllocationCommand({...ack,revision:2},c),false);
  assert.equal(confirmsAllocationCommand({...ack,reimbursementConfirmed:true},c),false);
});
test('same-tab queue retains one command across uncertain reply and rejects other scopes',()=>{
  clearForeignAllocation(null);
  const c=makeAllocationSave(request,preview,history,req)!;
  assert.equal(retainAllocation('session-a','role-a',c),true);
  assert.equal(retainAllocation('session-a','role-a',c),false);
  assert.equal(beginAllocation('session-a','role-b'),null);
  const entry=beginAllocation('session-a','role-a')!;
  assert.equal(beginAllocation('session-a','role-a'),null);
  endAllocation(entry,false);
  const retry=beginAllocation('session-a','role-a')!;
  assert.deepEqual(retry.command,c);
  endAllocation(retry,true);
  assert.equal(pendingAllocation('session-a'),null);
  assert.equal(retainAllocation('session-a','role-a',c),true);
  clearForeignAllocation('session-b');
  assert.equal(pendingAllocation('session-b'),null);
});
