import test from 'node:test';
import assert from 'node:assert/strict';
import {Router} from '../src/http/router.ts';
import type {Db} from '../src/db/index.ts';
import {config} from '../src/config.ts';
import {registerDebtReportRoutes} from '../src/http/debtReportRoutes.ts';
import type {CanonicalDebtReportSource} from '../src/services/debtReportRead.ts';
import {projectDebtCalendar} from '../src/domain/debtCalendar.ts';
import type {Obligation,DebtSnapshot} from '../src/domain/debtObligations.ts';
import type {BankDebtSnapshot} from '../src/domain/debtBankReconciliation.ts';
const scope={accountingKey:'org',currency:'RUB',asOfDay:'2026-11-29'};
const base:Obligation={id:'a',sourceKey:'source:a',counterpartyKey:'co',accountingKey:'org',currency:'RUB',
  direction:'payable',funds:'own',status:'confirmed',recognizedDay:'2026-11-01',dueDay:'2026-11-28',principalMinor:'100'};
const other=(id:string,patch:Partial<Obligation>={}):Obligation=>({...base,id,sourceKey:'source:'+id,...patch});
const bank:BankDebtSnapshot={coverage:'complete',transfers:[],allocations:[]};
const debt=(obligations:Obligation[]):DebtSnapshot=>({scope,coverage:'complete',obligations,events:[]});
test('calendar retains overdue and missing dates and isolates own/transit and directions',()=>{
  const r=projectDebtCalendar(debt([base,other('b'),other('c',{funds:'transit'}),other('d',{direction:'receivable'}),
    other('e',{dueDay:null}),other('f',{status:'disputed'}),other('g',{dueDay:scope.asOfDay})]),bank);
  assert.equal(r.status,'complete');if(r.status!=='complete')throw Error(r.reason);
  assert.equal(r.items.length,5);assert.equal(r.uncertainObligationCount,1);
  assert.equal(r.items.find(x=>x.timing==='overdue'&&x.funds==='own'&&x.direction==='payable')?.outstandingMinor,'200');
  assert.equal(r.items.at(-1)?.timing,'unknown_due');assert.equal(r.actualPaymentSchedule,false);
});
test('calendar cannot show a verified schedule from incomplete bank coverage',()=>{
  assert.equal(projectDebtCalendar(debt([base]),{...bank,coverage:'partial'}).status,'unknown');
});
test('calendar excludes fully settled obligations and uses net outstanding',()=>{
  const d=debt([base,other('b')]);
  const events=[{allocationKey:'a1',obligationId:'a',accountingKey:'org',currency:'RUB',day:'2026-11-10',sequence:1,
    status:'confirmed' as const,kind:'settlement' as const,amountMinor:'100'}];
  const r=projectDebtCalendar({...d,events},{coverage:'complete',transfers:[{transferKey:'t',accountingKey:'org',currency:'RUB',
    day:'2026-11-10',flow:'outgoing',amountMinor:'100',otherAllocationMinor:'0'}],
    allocations:[{allocationKey:'a1',transferKey:'t',amountMinor:'100'}]});
  assert.equal(r.status,'complete');if(r.status!=='complete')throw Error(r.reason);
  assert.equal(r.items[0].obligationCount,1);assert.equal(r.items[0].outstandingMinor,'100');
});
test('source and flag are both required, no payment or mutation routes',()=>{
  const source:CanonicalDebtReportSource={async readAuthorizedSnapshot(){return {status:'unavailable'};}};
  for(const [s,enabled] of [[undefined,true],[source,false],[source,true]] as const){
    const r=new Router();registerDebtReportRoutes(r,{} as Db,s,enabled);
    assert.ok(r.match('GET','/api/admin/finance/debt/availability'));
    assert.equal(!!r.match('POST','/api/admin/finance/debt/report'),!!s&&enabled&&!config.sandboxInstance);
    assert.equal(r.match('POST','/api/admin/finance/debt/pay'),null);
  }
});
