import test from 'node:test';
import assert from 'node:assert/strict';
import {rollupExternalExpenses,type ExpenseRollupPeriod,type ExpenseServiceEvidence} from '../src/domain/externalExpenseRollup.ts';
import type {ExpenseFact,ExpenseCoverage} from '../src/domain/externalCostEvidence.ts';
const period:ExpenseRollupPeriod={accountingKey:'org-a',currency:'RUB',startDay:'2026-11-01',
  endDay:'2026-11-02',expectedServiceKeys:['sms','server']};
const asOf='2026-11-03';
function entry(serviceKey:string,amountMinor:number,category:ExpenseFact['category']='variable'):ExpenseServiceEvidence{
  const scope={accountingKey:period.accountingKey,currency:period.currency,serviceKey};
  return {serviceKey,facts:[{...scope,operationKey:'billing:'+serviceKey,sourceRef:'invoice:1',
    day:period.startDay,state:'reconciled',category,kind:'charge',amountMinor}],
    coverage:[{...scope,day:period.startDay,complete:true,usage:null}]};
}
const sms=()=>entry('sms',1000),server=()=>entry('server',5000,'fixed');
test('canonical scopes aggregate exact cost categories, credits and excluded estimates',()=>{
  const s=sms(),v=server();
  const credit:ExpenseFact={...s.facts[0],operationKey:'billing:credit',kind:'credit',amountMinor:250};
  const estimated:ExpenseFact={...s.facts[0],operationKey:'forecast:sms',state:'estimate',amountMinor:9000};
  const r=rollupExternalExpenses(period,[{...s,facts:[...s.facts,credit,estimated]},v],asOf);
  assert.equal(r.status,'complete');if(r.status!=='complete')throw Error('expected complete');
  assert.deepEqual(r.totals,{chargesMinor:'6000',creditsMinor:'250',netMinor:'5750',fixedNetMinor:'5000',
    variableNetMinor:'750',unclassifiedNetMinor:'0'});
  assert.equal(r.estimateCount,1);assert.equal(r.allBusinessExpensesConfirmed,false);
  assert.deepEqual(r.services.map(x=>x.serviceKey),['server','sms']);
  assert.doesNotMatch(JSON.stringify(r),/invoice:1|billing:sms/);
});
test('missing, duplicate or unrequested scope blocks aggregate',()=>{
  const cases:[ExpenseServiceEvidence[],string][]=[
    [[sms()],'missing_scope'],[[sms(),sms()],'duplicate_scope'],
    [[sms(),server(),entry('bank',3)],'unexpected_scope']];
  for(const [rows,reason] of cases){
    const r=rollupExternalExpenses(period,rows,asOf);
    assert.equal(r.status,'unknown');if(r.status==='unknown')assert.equal(r.reason,reason);
    assert.equal(r.totals,null);
  }
  assert.equal(rollupExternalExpenses({...period,expectedServiceKeys:[]},[],asOf).status,'unknown');
});
test('scope mismatches, incomplete days and pending entries never masquerade as zero',()=>{
  const s=sms(),v=server();
  const incomplete:ExpenseCoverage={...s.coverage[0],complete:false};
  for(const wrong of [{...s,coverage:[]},{...s,coverage:[incomplete]},
    {...s,facts:[{...s.facts[0],state:'pending' as const}]},
    {...s,facts:[{...s.facts[0],currency:'USD'}]},
    {...s,facts:[{...s.facts[0],accountingKey:'other'}]}]){
    assert.equal(rollupExternalExpenses(period,[wrong,v],asOf).totals,null);
  }
  assert.equal(rollupExternalExpenses(period,[s,v],'2026-11-01').totals,null);
});
test('same canonical operation across services blocks double counting',()=>{
  const s=sms(),v=server();
  const r=rollupExternalExpenses(period,[s,{...v,facts:[{...v.facts[0],operationKey:s.facts[0].operationKey}]}],asOf);
  assert.deepEqual(r,{status:'unknown',reason:'duplicate_operation',serviceKey:'server',totals:null});
});
test('verified empty day differs from missing data; unclassified amount stays explicit',()=>{
  const s=sms(),v=entry('server',5000,'unclassified');
  const r=rollupExternalExpenses(period,[{...s,facts:[]},v],asOf);
  assert.equal(r.status,'complete');if(r.status!=='complete')throw Error('expected complete');
  assert.equal(r.totals.netMinor,'5000');assert.equal(r.totals.unclassifiedNetMinor,'5000');
  assert.equal(r.services.find(x=>x.serviceKey==='sms')?.netMinor,'0');
});
test('aggregate beyond Number safe range stays exact and JSON serializable',()=>{
  const max=Number.MAX_SAFE_INTEGER;
  const r=rollupExternalExpenses(period,[entry('sms',max),entry('server',max,'fixed')],asOf);
  assert.equal(r.status,'complete');if(r.status!=='complete')throw Error('expected complete');
  assert.equal(r.totals.netMinor,(2n*BigInt(max)).toString());assert.doesNotThrow(()=>JSON.stringify(r));
});
