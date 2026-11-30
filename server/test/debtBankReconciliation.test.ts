import test from 'node:test';
import assert from 'node:assert/strict';
import {projectBankReconciledObligations,type BankDebtSnapshot,type BankTransferEvidence} from '../src/domain/debtBankReconciliation.ts';
import type {DebtSnapshot,Obligation,DebtEvent} from '../src/domain/debtObligations.ts';
const scope={accountingKey:'org',currency:'RUB',asOfDay:'2026-11-30'};
const o:Obligation={...scope,id:'o1',sourceKey:'invoice1',counterpartyKey:'co',direction:'receivable',
  funds:'own',status:'confirmed',recognizedDay:'2026-11-01',dueDay:null,principalMinor:'10000'};
const o2:Obligation={...o,id:'o2',sourceKey:'invoice2'};
const e:DebtEvent={accountingKey:'org',currency:'RUB',allocationKey:'a1',obligationId:'o1',sequence:1,
  day:'2026-11-10',status:'confirmed',kind:'settlement',amountMinor:'3000'};
const e2:DebtEvent={...e,allocationKey:'a2',obligationId:'o2',amountMinor:'2000'};
const t:BankTransferEvidence={accountingKey:'org',currency:'RUB',transferKey:'bank1',flow:'incoming',day:e.day,
  amountMinor:'6000',otherAllocationMinor:'1000'};
const debt:DebtSnapshot={scope,coverage:'complete',obligations:[o,o2],events:[e,e2]};
const bank:BankDebtSnapshot={coverage:'complete',transfers:[t],allocations:[
  {allocationKey:'a1',transferKey:'bank1',amountMinor:'3000'},{allocationKey:'a2',transferKey:'bank1',amountMinor:'2000'}]};
const project=(b:BankDebtSnapshot=bank,d:DebtSnapshot=debt)=>projectBankReconciledObligations(d,b);
test('one transfer split across two obligations, remainder explicit and not revenue',()=>{
  const r=project();assert.equal(r.status,'complete');if(r.status!=='complete')throw Error(r.reason);
  assert.equal(r.totals.own.receivable.outstandingMinor,'15000');assert.equal(r.bankTransferCount,1);
  assert.equal(r.bankAllocationCount,2);assert.equal(r.revenueRecognized,false);
});
test('over-allocation, under-allocation and duplicate evidence never pass',()=>{
  for(const b of [{...bank,transfers:[{...t,amountMinor:'5999'}]},{...bank,transfers:[{...t,amountMinor:'6001'}]},
    {...bank,transfers:[t,t]},{...bank,allocations:[...bank.allocations,bank.allocations[0]]}])
    assert.equal(project(b).totals,null);
});
test('missing proof or amount/date/direction/scope mismatch blocks factual balance',()=>{
  for(const b of [{...bank,coverage:'partial' as const},{...bank,allocations:[bank.allocations[0]]},
    {...bank,allocations:[{...bank.allocations[0],amountMinor:'2999'},bank.allocations[1]]},
    {...bank,transfers:[{...t,flow:'outgoing' as const}]},{...bank,transfers:[{...t,day:'2026-11-11'}]},
    {...bank,transfers:[{...t,accountingKey:'other'}]}])assert.equal(project(b).totals,null);
});
test('refund must link prior settlement and have opposite verified cash flow',()=>{
  const refund:DebtEvent={...e,allocationKey:'ret1',sequence:2,day:'2026-11-12',kind:'settlement_return',returnsAllocationKey:'a1',amountMinor:'1000'};
  const rbank:BankDebtSnapshot={...bank,transfers:[t,{...t,transferKey:'bank2',flow:'outgoing',day:refund.day,amountMinor:'1000',otherAllocationMinor:'0'}],
    allocations:[...bank.allocations,{allocationKey:'ret1',transferKey:'bank2',amountMinor:'1000'}]};
  const r=project(rbank,{...debt,events:[e,e2,refund]});
  assert.equal(r.status,'complete');if(r.status!=='complete')throw Error(r.reason);
  assert.equal(r.totals.own.receivable.outstandingMinor,'16000');
  assert.equal(project({...rbank,transfers:[t,{...rbank.transfers[1],flow:'incoming'}]},{...debt,events:[e,e2,refund]}).totals,null);
});
test('pending payment is not allocated as received cash',()=>{
  assert.equal(project(bank,{...debt,events:[{...e,status:'pending'},e2]}).totals,null);
  assert.equal(project({...bank,transfers:[{...t,amountMinor:'3000'}],allocations:[bank.allocations[1]]},
    {...debt,events:[{...e,status:'pending'},e2]}).status,'complete');
});
