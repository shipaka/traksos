import test from 'node:test';
import assert from 'node:assert/strict';
import {summarizeDebtCounterparties,projectOwnLiquidity,type OwnLiquidityEvidence} from '../src/domain/debtLiquidity.ts';
import type {Obligation,DebtSnapshot} from '../src/domain/debtObligations.ts';
import type {BankDebtSnapshot} from '../src/domain/debtBankReconciliation.ts';
const scope={accountingKey:'org',currency:'RUB',asOfDay:'2026-11-30'};
const o:Obligation={id:'a',sourceKey:'source:a',counterpartyKey:'co',accountingKey:'org',currency:'RUB',
  direction:'payable',funds:'own',status:'confirmed',recognizedDay:'2026-11-01',dueDay:'2026-12-01',principalMinor:'6000'};
const other=(id:string,patch:Partial<Obligation>={}):Obligation=>({...o,id,sourceKey:'source:'+id,...patch});
const d=(obligations:Obligation[]):DebtSnapshot=>({scope,coverage:'complete',obligations,events:[]});
const bank:BankDebtSnapshot={coverage:'complete',transfers:[],allocations:[]};
const cash:OwnLiquidityEvidence={...scope,coverage:'complete',availableOwnMinor:'5000',sourceRef:'verified:balance'};
const assumptions={horizonDays:7,reserveMinor:'1000'};
function scenario(obligations:Obligation[]){const r=projectOwnLiquidity(d(obligations),bank,cash,assumptions);
  if(r.status!=='scenario')throw Error(r.reason);return r;}
test('counterparty groups preserve gross directions and ownership; disputed excluded',()=>{
  const r=summarizeDebtCounterparties(d([o,other('b',{direction:'receivable',principalMinor:'2000'}),
    other('c',{funds:'transit'}),other('d',{status:'disputed'})]),bank);
  assert.equal(r.status,'complete');if(r.status!=='complete')throw Error(r.reason);
  assert.equal(r.groups.length,3);
  assert.equal(r.groups.find(g=>g.funds==='own'&&g.direction==='payable')?.outstandingMinor,'6000');
  assert.equal(r.groups.find(g=>g.funds==='own'&&g.direction==='payable')?.uncertainCount,1);
  assert.equal(r.nettingApplied,false);
});
test('cash scenario exposes intraday gap despite same-day receipt',()=>{
  const r=scenario([o,other('b',{direction:'receivable',principalMinor:'8000'})]);
  assert.equal(r.scenarios.scheduledReceipts.firstNegativeDay,1);
  assert.equal(r.scenarios.scheduledReceipts.endingMinor,'7000');
  assert.equal(r.scenarios.scheduledReceipts.minimumMinor,'-1000');
  assert.equal(r.scenarios.noReceipts.endingMinor,'-1000');
  assert.equal(r.scenarios.noReceipts.reserveShortfallMinor,'2000');
});
test('transit funds, overdue and undated receivables excluded; unknown due payable stress immediate',()=>{
  const r=scenario([other('a',{dueDay:null,principalMinor:'1000'}),other('b',{dueDay:'2026-11-29',principalMinor:'1000'}),
    other('c',{direction:'receivable',dueDay:null}),other('d',{direction:'receivable',dueDay:'2026-11-29'}),
    other('e',{direction:'receivable',funds:'transit'}),other('f',{funds:'transit'}),
    other('g',{dueDay:'2026-12-08'}),other('h',{status:'pending'})]);
  assert.equal(r.timeline[0].assumedPaymentsMinor,'2000');
  assert.equal(r.scenarios.scheduledReceipts.endingMinor,'3000');
  assert.equal(r.excluded.transitReceivablesMinor,'6000');assert.equal(r.excluded.transitPayablesMinor,'6000');
  assert.equal(r.excluded.undatedReceivablesMinor,'6000');assert.equal(r.excluded.overdueReceivablesMinor,'6000');
  assert.equal(r.excluded.laterPayablesMinor,'6000');assert.equal(r.excluded.uncertainOwnObligations,1);
});
test('no independent complete balance or bank coverage, no forecast',()=>{
  for(const x of [{...cash,coverage:'partial' as const},{...cash,asOfDay:'2026-11-29'},
    {...cash,accountingKey:'wrong'},{...cash,availableOwnMinor:'-1'}])
    assert.equal(projectOwnLiquidity(d([o]),bank,x,assumptions).scenarios,null);
  assert.equal(projectOwnLiquidity(d([o]),{...bank,coverage:'partial'},cash,assumptions).scenarios,null);
});
test('cutoff day and horizon endpoints included and reserve breach not called bankruptcy',()=>{
  const r=scenario([other('a',{dueDay:'2026-11-30',principalMinor:'500'}),other('b',{dueDay:'2026-12-07',principalMinor:'4000'})]);
  assert.equal(r.timeline.length,8);assert.equal(r.timeline[7].assumedPaymentsMinor,'4000');
  assert.equal(r.scenarios.noReceipts.firstBelowReserveDay,7);assert.equal(r.scenarios.noReceipts.firstNegativeDay,null);
  assert.equal(r.completeCashForecast,false);assert.equal(r.automaticFunding,false);
});
test('large integer amounts remain exact',()=>{
  const r=scenario([other('a',{principalMinor:'9007199254740993000'})]);
  assert.equal(r.scenarios.noReceipts.endingMinor,'-9007199254740988000');
});
