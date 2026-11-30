import test from 'node:test';
import assert from 'node:assert/strict';
import {projectObligations,type DebtSnapshot,type Obligation,type DebtEvent} from '../src/domain/debtObligations.ts';
const scope={accountingKey:'org-a',currency:'RUB',asOfDay:'2026-11-30'};
const o:Obligation={id:'ob-1',sourceKey:'contract:1',counterpartyKey:'company-a',accountingKey:'org-a',currency:'RUB',
  direction:'receivable',funds:'own',status:'confirmed',recognizedDay:'2026-11-01',dueDay:'2026-11-29',principalMinor:'100000'};
const e:DebtEvent={allocationKey:'alloc-1',obligationId:o.id,accountingKey:o.accountingKey,currency:o.currency,
  sequence:1,day:'2026-11-10',status:'confirmed',kind:'settlement',amountMinor:'40000'};
const input=(obligations:Obligation[]=[o],events:DebtEvent[]=[]):DebtSnapshot=>({scope,coverage:'complete',obligations,events});
function complete(s:DebtSnapshot){const r=projectObligations(s);if(r.status!=='complete')throw Error(r.reason);return r;}
test('partial settlement, refund and principal credit are separate, exactly summed',()=>{
  const r=complete(input([o],[e,{...e,allocationKey:'ret',sequence:2,kind:'settlement_return',returnsAllocationKey:e.allocationKey,amountMinor:'10000'},
    {...e,allocationKey:'credit',sequence:3,kind:'principal_decrease',amountMinor:'5000'}]));
  assert.equal(r.items[0].principalMinor,'95000');assert.equal(r.items[0].settledMinor,'30000');
  assert.equal(r.items[0].outstandingMinor,'65000');assert.equal(r.totals.own.receivable.overdueMinor,'65000');
  assert.equal(r.revenueRecognized,false);
});
test('pending payment and disputed claims never become confirmed cash or debt',()=>{
  const disputed:Obligation={...o,id:'ob-2',sourceKey:'contract:2',status:'disputed'};
  const r=complete(input([o,disputed],[{...e,status:'pending'}]));
  assert.equal(r.totals.own.receivable.outstandingMinor,'100000');
  assert.equal(r.items[0].pendingEventCount,1);assert.equal(r.items[1].includedInConfirmedTotals,false);
  assert.equal(r.uncertainCount,1);
});
test('own vs transit, payables vs receivables and overpayment never net',()=>{
  const payable:Obligation={...o,id:'ob-2',sourceKey:'contract:2',direction:'payable',funds:'transit',principalMinor:'50000'};
  const r=complete(input([o,payable],[{...e,amountMinor:'120000'}]));
  assert.equal(r.totals.own.receivable.outstandingMinor,'0');
  assert.equal(r.totals.own.receivable.overpaymentMinor,'20000');
  assert.equal(r.totals.transit.payable.outstandingMinor,'50000');assert.equal(r.nettingApplied,false);
});
test('due buckets are mutually exclusive, unknown due separate',()=>{
  const dates=[null,'2026-11-29','2026-11-30','2026-12-07','2026-12-08','2026-12-30','2026-12-31'];
  const r=complete(input(dates.map((dueDay,i)=>({...o,id:'ob-'+i,sourceKey:'source-'+i,dueDay,principalMinor:'100'}))));
  const b=r.totals.own.receivable;
  assert.equal(b.outstandingMinor,'700');assert.equal(b.overdueMinor,'100');assert.equal(b.dueTodayMinor,'100');
  assert.equal(b.within7Minor,'100');assert.equal(b.within30Minor,'200');assert.equal(b.laterMinor,'100');assert.equal(b.unknownDueMinor,'100');
});
test('incomplete source never reports zero; proven empty source does',()=>{
  assert.equal(projectObligations({...input([],[]),coverage:'partial'}).totals,null);
  assert.equal(complete(input([],[])).totals.own.payable.outstandingMinor,'0');
});
test('duplicates, wrong legal perimeter, currency or unmatched allocation fail closed',()=>{
  for(const s of [input([o,o]),input([o,{...o,id:'ob-2'}]),input([o],[e,e]),input([{...o,currency:'USD'}]),
    input([o],[{...e,accountingKey:'other'}]),input([o],[{...e,obligationId:'missing'}])])
    assert.equal(projectObligations(s).totals,null);
});
test('returns require original confirmed allocation and cannot exceed its value',()=>{
  const ret:DebtEvent={...e,allocationKey:'return',sequence:2,kind:'settlement_return',returnsAllocationKey:e.allocationKey,amountMinor:'40001'};
  for(const events of [[ret],[e,ret],[{...e,status:'pending' as const},ret],[e,{...ret,amountMinor:'30000'},
    {...ret,allocationKey:'return2',sequence:3,amountMinor:'20000'}]])
    assert.equal(projectObligations(input([o],events)).totals,null);
});
test('invalid chronology, invalid calendar dates, and negative principal are refused',()=>{
  for(const s of [input([{...o,dueDay:'2026-02-30'}]),input([o],[{...e,day:'2026-12-01'}]),
    input([o],[e,{...e,allocationKey:'dup-seq'}]),
    input([o],[{...e,kind:'principal_decrease',amountMinor:'100001'}])])
    assert.equal(projectObligations(s).totals,null);
});
test('large balances remain exact strings without numeric rounding',()=>{
  const r=complete(input([{...o,principalMinor:'900719925474099312345'},{...o,id:'ob-2',sourceKey:'contract:2',principalMinor:'1'}]));
  assert.equal(r.totals.own.receivable.outstandingMinor,'900719925474099312346');
  assert.doesNotThrow(()=>JSON.stringify(r));
});
