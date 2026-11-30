import test from 'node:test';
import assert from 'node:assert/strict';
import type {Db,Queryable} from '../src/db/index.ts';
import type {AuthUser} from '../src/http/router.ts';
import {config} from '../src/config.ts';
import {readDebtReport,type CanonicalDebtReportSource,type DebtSourceResult} from '../src/services/debtReportRead.ts';
const actor:AuthUser={id:'a',phone:'',name:null,roles:['admin'],status:'active',owner_id:null};
const scope={accountingKey:'org',currency:'RUB',asOfDay:'2026-11-29'};
const now=()=>new Date('2026-11-29T21:15:00Z');
const ready:DebtSourceResult={status:'ready',debt:{scope,coverage:'complete',obligations:[],events:[]},
  bank:{coverage:'complete',transfers:[],allocations:[]},opening:null};
function fixture(result:DebtSourceResult,active=true){
  const calls:string[]=[];
  const q:Queryable={async one<T>(sql:string){calls.push(sql);return (active?{id:'a'}:null) as T|null;},
    async query<T>(){throw Error('unexpected query');}};
  const db:Db={...q,tx:fn=>fn(q),driver:'pg',exec:async()=>{},close:async()=>{}};
  const source:CanonicalDebtReportSource={async readAuthorizedSnapshot(tx,id,s){
    assert.equal(tx,q);assert.equal(id,actor.id);assert.deepEqual(s,scope);calls.push('source');return result;}};
  return {db,source,calls};
}
test('source gets only scoped trusted query; no opening balance does not erase confirmed debts',async()=>{
  if(config.sandboxInstance)return;
  const f=fixture(ready);
  const r=await readDebtReport(f.db,f.source,actor,{...scope,liquidity:{horizonDays:7,reserveMinor:'100'}},now);
  assert.equal(r.status,'report');if(r.status!=='report')throw Error(r.reason);
  assert.equal(r.summary.totals.own.receivable.outstandingMinor,'0');
  assert.equal(r.liquidity?.status,'unknown');
  assert.match(f.calls[0],/admin_preview_until is null/);assert.equal(f.calls[1],'source');
});
test('revoked admin and canonical source denial fail closed',async()=>{
  if(config.sandboxInstance)return;
  const f=fixture(ready,false);
  await assert.rejects(readDebtReport(f.db,f.source,actor,scope,now),{status:403});
  assert.equal(f.calls.length,1);
  const denied=fixture({status:'denied'});
  await assert.rejects(readDebtReport(denied.db,denied.source,actor,scope,now),{status:403});
});
test('non-admin and open Moscow day rejected before reads',async()=>{
  if(config.sandboxInstance)return;
  const f=fixture(ready);
  await assert.rejects(readDebtReport(f.db,f.source,{...actor,roles:['client']},scope,now),{status:403});
  await assert.rejects(readDebtReport(f.db,f.source,actor,{...scope,asOfDay:'2026-11-30'},now),{status:400});
  assert.equal(f.calls.length,0);
});
test('unavailable source and mismatched returned scope do not emit totals',async()=>{
  if(config.sandboxInstance)return;
  const unavailable=fixture({status:'unavailable'});
  assert.equal((await readDebtReport(unavailable.db,unavailable.source,actor,scope,now)).summary,null);
  if(ready.status!=='ready')throw Error('bad fixture');
  const mismatch=fixture({...ready,debt:{...ready.debt,scope:{...scope,currency:'USD'}}});
  assert.equal((await readDebtReport(mismatch.db,mismatch.source,actor,scope,now)).summary,null);
});
