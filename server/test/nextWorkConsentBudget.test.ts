import test from 'node:test';
import assert from 'node:assert/strict';
import type {Db,Queryable} from '../src/db/index.ts';
import {NextWorkConsentBudget,type ConsentBudgetPolicy,type ConsentBudgetLane} from '../src/services/nextWorkConsentBudget.ts';
const actor={performerId:'00000000-0000-4000-8000-000000000001',sessionHash:'ab'.repeat(32)};
const cap={globalPerMinute:20,actorPerMinute:5,sessionPerMinute:3};
const policy:ConsentBudgetPolicy={enabled:true,lanes:{read:cap,enable:cap,withdraw:cap}};
type Row={kind:string;subject:string;minute:number;used:number};
function harness(opts:{policy?:ConsentBudgetPolicy;lock?:boolean;live?:boolean;rows?:Row[];fail?:boolean}={}){
  const calls:{sql:string;params?:unknown[]}[]=[],saved:unknown[][]=[];
  let txs=0,writes:unknown[][]=[];
  const q:Queryable={
    async one<T>(sql:string,params?:unknown[]):Promise<T|null>{
      calls.push({sql,params});return (sql.includes('pg_try_advisory')?{ok:opts.lock??true}:
        opts.live===false?null:{minute:'100'}) as T|null;
    },
    async query<T>(sql:string,params?:unknown[]):Promise<T[]>{
      calls.push({sql,params});if(sql.includes('select kind'))return (opts.rows??[]) as unknown as T[];
      writes.push(params??[]);if(opts.fail&&writes.length===2)throw Error('rollback');return [];
    }
  };
  const db:Db={...q,driver:'pg',async tx<T>(fn:(q:Queryable)=>Promise<T>){
    txs++;writes=[];const r=await fn(q);saved.push(...writes);return r;
  },async exec(){throw Error('unexpected');},async close(){}};
  return {svc:new NextWorkConsentBudget(db,opts.policy??policy),calls,saved,txs:()=>txs};
}
test('distinct lanes, lock namespaces and session digests',async()=>{
  const keys:string[]=[],locks:string[]=[];
  for(const lane of ['read','enable','withdraw'] as ConsentBudgetLane[]){
    const h=harness();assert.equal(await h.svc.reserve(actor,lane),true);
    assert.deepEqual(h.saved.slice(0,2),[[lane,'global','*',100,1],[lane,'actor',actor.performerId,100,1]]);
    const key=String(h.saved[2]![2]);assert.notEqual(key,actor.sessionHash);keys.push(key);
    locks.push(String(h.calls[0]!.params?.[0]));
    assert.match(h.calls[2]!.sql,/where lane=\$1/);
  }
  assert.equal(new Set(keys).size,3);assert.equal(new Set(locks).size,3);
});
test('invalid configuration and lane deny before DB',async()=>{
  const h=harness({policy:{...policy,lanes:{...policy.lanes,withdraw:{...cap,sessionPerMinute:6}}}});
  assert.equal(await h.svc.reserve(actor,'read'),false);assert.equal(h.txs(),0);
});
test('no active session, contention, exhausted or future counters deny',async()=>{
  for(const opts of [{live:false},{lock:false},{rows:[{kind:'global',subject:'*',minute:100,used:20}]},
    {rows:[{kind:'global',subject:'*',minute:101,used:1}]}]){
    const h=harness(opts);assert.equal(await h.svc.reserve(actor,'withdraw'),false);assert.equal(h.saved.length,0);
  }
});
test('partial write failure rolls back reservation',async()=>{
  const h=harness({fail:true});assert.equal(await h.svc.reserve(actor,'enable'),false);assert.equal(h.saved.length,0);
});
