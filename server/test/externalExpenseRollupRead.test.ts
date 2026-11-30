import test from 'node:test';
import assert from 'node:assert/strict';
import type {Db,Queryable} from '../src/db/index.ts';
import type {AuthUser} from '../src/http/router.ts';
import type {ExpenseRollupPeriod} from '../src/domain/externalExpenseRollup.ts';
import {readExternalExpenseRollup} from '../src/services/externalExpenseRollupRead.ts';
const actor:AuthUser={id:'a',phone:'',name:null,roles:['admin'],status:'active',owner_id:null};
const period:ExpenseRollupPeriod={accountingKey:'org-a',currency:'RUB',expectedServiceKeys:['sms','server'],
  startDay:'2026-11-01',endDay:'2026-11-02'};
const now=()=>new Date('2026-11-03T12:00:00Z');
const coverage=period.expectedServiceKeys.map(serviceKey=>({accountingKey:'org-a',currency:'RUB',serviceKey,
  day:period.startDay,complete:true,usage:null}));
function fixture(snapshot:unknown,active=true){
  const calls:{sql:string;params?:unknown[]}[]=[];
  const q:Queryable={async one<T>(sql:string,params?:unknown[]){
    calls.push({sql,params});return (calls.length===1?(active?{id:'a'}:null):snapshot) as T|null;
  },async query<T>(){throw Error('unexpected query');}};
  const db:Db={...q,driver:'pg',tx:fn=>fn(q),exec:async()=>{},close:async()=>{}};
  return {db,calls};
}
test('rollup reads selected scopes in one authorized snapshot; proven empty periods are zero',async()=>{
  const {db,calls}=fixture({scopeCount:2,facts:[],coverage});
  const result=await readExternalExpenseRollup(db,actor,period,now);
  assert.equal(result.status,'complete');if(result.status!=='complete')throw Error('expected complete');
  assert.equal(result.totals.netMinor,'0');
  assert.equal(calls.length,2);
  assert.match(calls[0].sql,/admin_preview_until is null/);
  assert.match(calls[1].sql,/g.revoked_at is null/);
  assert.match(calls[1].sql,/cardinality/);
  assert.deepEqual(calls[1].params,['a','org-a','RUB',['sms','server'],'2026-11-01','2026-11-02']);
});
test('partial authorization fails without disclosing any scope',async()=>{
  const {db}=fixture({scopeCount:1,facts:[],coverage});
  await assert.rejects(readExternalExpenseRollup(db,actor,period,now),{status:403});
  const no=fixture(null,false);
  await assert.rejects(readExternalExpenseRollup(no.db,actor,period,now),{status:403});
  assert.equal(no.calls.length,1);
});
test('incomplete coverage and excessive facts return unknown, no total',async()=>{
  const gap=fixture({scopeCount:2,facts:[],coverage:[coverage[0]]});
  assert.equal((await readExternalExpenseRollup(gap.db,actor,period,now)).totals,null);
  const oversized=fixture({scopeCount:2,facts:Array(100001).fill(null),coverage});
  assert.equal((await readExternalExpenseRollup(oversized.db,actor,period,now)).totals,null);
});
test('non-admin and invalid or future period never query storage',async()=>{
  const {db,calls}=fixture(null);
  await assert.rejects(readExternalExpenseRollup(db,{...actor,roles:['client']},period,now),{status:403});
  await assert.rejects(readExternalExpenseRollup(db,actor,{...period,endDay:'2026-11-04'},now),{status:400});
  await assert.rejects(readExternalExpenseRollup(db,actor,{...period,expectedServiceKeys:['sms','sms']},now),{status:400});
  assert.equal(calls.length,0);
});
