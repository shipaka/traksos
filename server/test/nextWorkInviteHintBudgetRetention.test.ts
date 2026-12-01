import test from 'node:test';
import assert from 'node:assert/strict';
import type {Db,Queryable} from '../src/db/index.ts';
import {INVITE_HINT_BUDGET_LOCK} from '../src/services/nextWorkInviteHintBudget.ts';
import {NextWorkInviteHintBudgetRetention,type InviteHintBudgetRetentionPolicy} from '../src/services/nextWorkInviteHintBudgetRetention.ts';

type Clock={minute:string|number;watermark:string|number;used:number};
const policy={enabled:true,retentionMinutes:10,batchSize:20};
function harness(opts:{policy?:Partial<InviteHintBudgetRetentionPolicy>;driver?:Db['driver'];lock?:boolean;
  clock?:Clock|null;deleted?:number|string|null;fail?:boolean}={}){
  const calls:{sql:string;params?:unknown[]}[]=[];
  let txs=0,committed=false,rolledBack=false;
  const q:Queryable={
    async query<T>():Promise<T[]>{throw new Error('unexpected query');},
    async one<T>(sql:string,params?:unknown[]):Promise<T|null>{
      calls.push({sql,params});
      if(sql.includes('pg_try_advisory'))return {ok:opts.lock??true} as T;
      if(sql.includes('as watermark'))return (opts.clock===undefined?
        {minute:'120',watermark:'100',used:1}:opts.clock) as T|null;
      if(sql.includes('with victims')){
        if(opts.fail)throw new Error('simulated delete failure');
        return (opts.deleted===null?null:{deleted:opts.deleted??3}) as T|null;
      }
      throw new Error('unexpected query');
    }
  };
  const db:Db={...q,driver:opts.driver??'pg',async tx<T>(fn:(q:Queryable)=>Promise<T>){
    txs++;try{const result=await fn(q);committed=true;return result;}
    catch(e){rolledBack=true;throw e;}
  },async exec(){throw new Error('unexpected');},async close(){}};
  return {svc:new NextWorkInviteHintBudgetRetention(db,{...policy,...opts.policy}),calls,
    txs:()=>txs,committed:()=>committed,rolledBack:()=>rolledBack};
}
test('disabled, mini and invalid approved policy never access database',async()=>{
  for(const opts of [{policy:{enabled:false}},{driver:'mini' as const},
    {policy:{retentionMinutes:0}},{policy:{retentionMinutes:525601}},
    {policy:{batchSize:0}},{policy:{batchSize:1001}},{policy:{batchSize:1.5}}]){
    const h=harness(opts);assert.deepEqual(await h.svc.prune(),{kind:'skipped'});
    assert.equal(h.txs(),0);
  }
});
test('nonblocking admission lock contention skips without attempting deletion',async()=>{
  const h=harness({lock:false});assert.deepEqual(await h.svc.prune(),{kind:'skipped'});
  assert.equal(h.calls.length,1);assert.deepEqual(h.calls[0]!.params,[INVITE_HINT_BUDGET_LOCK]);
});
test('missing or malformed global fence and DB clock rollback skip cleanup',async()=>{
  for(const clock of [null,{minute:99,watermark:100,used:1},{minute:'bad',watermark:100,used:1},
    {minute:100,watermark:'bad',used:1},{minute:100,watermark:100,used:0}]){
    const h=harness({clock});assert.deepEqual(await h.svc.prune(),{kind:'skipped'});
    assert.equal(h.calls.length,2);
  }
});
test('bounded deletion uses persisted global watermark even after a forward clock jump',async()=>{
  const h=harness({clock:{minute:100000,watermark:100,used:1}});
  assert.deepEqual(await h.svc.prune(),{kind:'completed',deleted:3});
  assert.equal(h.committed(),true);
  const c=h.calls[2]!;
  assert.deepEqual(c.params,[90,20]);
  assert.match(c.sql,/where kind in \('actor','session'\) and minute < \$1/);
  assert.match(c.sql,/order by minute,kind,subject limit \$2/);
  assert.match(c.sql,/b.kind in \('actor','session'\) and b.minute < \$1/);
  assert.match(c.sql,/count\(\*\)::int as deleted/);
});
test('too-early watermark performs no deletion',async()=>{
  const h=harness({clock:{minute:100,watermark:10,used:1}});
  assert.deepEqual(await h.svc.prune(),{kind:'completed',deleted:0});
  assert.equal(h.calls.length,2);
});
test('zero or exact batch result is valid and does not expose subject identifiers',async()=>{
  for(const deleted of [0,'20']){
    const h=harness({deleted});assert.deepEqual(await h.svc.prune(),{kind:'completed',deleted:Number(deleted)});
    assert.equal(h.committed(),true);
  }
});
test('failed or malformed delete result rolls transaction back',async()=>{
  for(const opts of [{fail:true},{deleted:null},{deleted:21},{deleted:-1},{deleted:'bad'}]){
    const h=harness(opts);assert.deepEqual(await h.svc.prune(),{kind:'skipped'});
    assert.equal(h.committed(),false);assert.equal(h.rolledBack(),true);
  }
});
