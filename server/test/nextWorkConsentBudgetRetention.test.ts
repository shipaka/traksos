import test from 'node:test';
import assert from 'node:assert/strict';
import type {Db,Queryable} from '../src/db/index.ts';
import {NextWorkConsentBudgetRetention} from '../src/services/nextWorkConsentBudgetRetention.ts';
function harness(rows:unknown[],enabled=true){
  const calls:{sql:string;params?:unknown[]}[]=[];let rolledBack=false;
  const q:Queryable={async query<T>():Promise<T[]>{throw Error('unexpected');},
    async one<T>(sql:string,params?:unknown[]):Promise<T|null>{calls.push({sql,params});return (rows.shift()??null) as T|null;}};
  const db:Db={...q,driver:'pg',async tx<T>(fn:(q:Queryable)=>Promise<T>){try{return await fn(q);}catch(e){rolledBack=true;throw e;}},
    async exec(){throw Error('unexpected');},async close(){}};
  return {svc:new NextWorkConsentBudgetRetention(db,{enabled,retentionMinutes:10,batchSize:20}),calls,rolledBack:()=>rolledBack};
}
test('lane isolated bounded deletion uses persistent global clock fence',async()=>{
  const h=harness([{ok:true},{now_min:1000,minute:100,used:1},{deleted:4}]);
  assert.deepEqual(await h.svc.prune('withdraw'),{kind:'completed',deleted:4});
  assert.deepEqual(h.calls[0]!.params,['next-work-consent-budget:v1:withdraw']);
  assert.deepEqual(h.calls[2]!.params,['withdraw',90,20]);
  assert.match(h.calls[2]!.sql,/b.lane=\$1/);
  assert.match(h.calls[2]!.sql,/b.kind in \('actor','session'\)/);
});
test('disabled, contention, missing or rollback clock fence cannot delete',async()=>{
  const off=harness([],false);assert.equal((await off.svc.prune('read')).kind,'skipped');assert.equal(off.calls.length,0);
  for(const rows of [[{ok:false}],[{ok:true},null],[{ok:true},{now_min:99,minute:100,used:1}]]){
    const h=harness(rows);assert.equal((await h.svc.prune('enable')).kind,'skipped');assert.ok(h.calls.length<=2);
  }
});
test('malformed deletion count forces rollback',async()=>{
  const h=harness([{ok:true},{now_min:100,minute:100,used:1},{deleted:21}]);
  assert.equal((await h.svc.prune('read')).kind,'skipped');assert.equal(h.rolledBack(),true);
});
