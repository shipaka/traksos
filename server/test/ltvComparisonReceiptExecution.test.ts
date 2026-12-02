import {test} from "node:test";
import assert from "node:assert/strict";
import type {Db,Queryable} from "../src/db/index.ts";
import {createLtvReceiptExecution,type LtvReceiptExecutionAuthority} from "../src/ops/ltvComparisonReceiptExecution.ts";
const identity={scopeId:"scope",actorDigest:"a".repeat(64),authorityEpoch:"session-epoch-1"};
const other={...identity,actorDigest:"b".repeat(64)};
const intent={scopeId:"scope",expectedGeneration:"7",reviewRef:"r8",bundleId:"b8"};
const policy={batchLimit:2,maxInFlight:1,deadlineMs:1000};
const allow:LtvReceiptExecutionAuthority={allowed:async()=>true,allowedBatch:async()=>true};
function deferred(){
  let resolve!:()=>void;
  const promise=new Promise<void>(r=>{resolve=r;});
  return {promise,resolve};
}
function fixture(){
  const calls:string[]=[];
  let budget=true;
  const make=(lane:string)=>{
    const q={
      async query<T>():Promise<T[]>{return [];},
      async one<T>(sql:string):Promise<T|null>{
        calls.push(lane+":"+sql);
        return (sql.includes("pg_is_in_recovery")?{primary:true}:
          lane==="budget"?{reserved:budget}:{generation:"8"}) as T;
      }
    } as Queryable;
    return {driver:"pg",tx:async<T>(fn:(q:Queryable)=>Promise<T>)=>fn(q)} as Db;
  };
  return {reader:make("reader"),budget:make("budget"),calls,denyBudget:()=>{budget=false;}};
}
test("composes actual budget and receipt with exact server identity",async()=>{
  const f=fixture();
  const authority:LtvReceiptExecutionAuthority={
    allowed:async i=>{assert.deepEqual(i,identity);return true;},
    allowedBatch:async(i,items)=>{assert.deepEqual(i,identity);assert.equal(items[0].reviewRef,"r8");return true;}
  };
  const runner=createLtvReceiptExecution(f.reader,f.budget,authority,policy);
  assert.deepEqual(await runner.run(identity,[intent]),{status:"observed",receipts:[{status:"recorded",generation:"8"}]});
  assert.equal(f.calls.filter(c=>c.includes("reserve_ltv_receipt_budget")).length,1);
  assert.equal(f.calls.filter(c=>c.includes("read_ltv_comparison_receipt")).length,1);
});
test("same actor and global concurrency cap refuse without starting more work",async()=>{
  const f=fixture(),entered=deferred(),gate=deferred();
  const runner=createLtvReceiptExecution(f.reader,f.budget,{...allow,allowedBatch:async()=>{
    entered.resolve();await gate.promise;return true;
  }},policy);
  const first=runner.run(identity,[intent]);await entered.promise;
  assert.deepEqual(await runner.run(identity,[intent]),{status:"unavailable"});
  assert.deepEqual(await runner.run(other,[intent]),{status:"unavailable"});
  assert.equal(f.calls.length,0);
  gate.resolve();assert.equal((await first).status,"observed");
});
test("actor cap remains across scopes even when global slots remain",async()=>{
  const f=fixture(),entered=deferred(),gate=deferred();
  const runner=createLtvReceiptExecution(f.reader,f.budget,{...allow,allowedBatch:async()=>{
    entered.resolve();await gate.promise;return true;
  }},{...policy,maxInFlight:2});
  const first=runner.run(identity,[intent]);await entered.promise;
  assert.deepEqual(await runner.run({...identity,scopeId:"other"},[{...intent,scopeId:"other"}]),{status:"unavailable"});
  gate.resolve();assert.equal((await first).status,"observed");
});
test("timeout signals abort but retains slot until unresolved provider settles",async()=>{
  const f=fixture(),entered=deferred(),gate=deferred();
  let signal:AbortSignal|undefined,hold=true;
  const runner=createLtvReceiptExecution(f.reader,f.budget,{...allow,allowedBatch:async(_i,_items,s)=>{
    if(hold){signal=s;entered.resolve();await gate.promise;}return true;
  }},{...policy,deadlineMs:30});
  const first=runner.run(identity,[intent]);await entered.promise;
  assert.deepEqual(await first,{status:"unavailable"});assert.equal(signal?.aborted,true);
  assert.deepEqual(await runner.run(other,[intent]),{status:"unavailable"});
  assert.equal(f.calls.length,0);
  hold=false;gate.resolve();await new Promise<void>(r=>setImmediate(r));
  assert.equal(f.calls.length,0);
  assert.equal((await runner.run(other,[intent])).status,"observed");
});
test("old authority epoch is never silently replaced by caller mutation",async()=>{
  const f=fixture(),mutable={...identity},input=[{...intent}];let live=true;
  const runner=createLtvReceiptExecution(f.reader,f.budget,{
    allowedBatch:async(i,items)=>{
      assert.equal(i.authorityEpoch,"session-epoch-1");assert.equal(items[0].reviewRef,"r8");
      mutable.authorityEpoch="session-epoch-2";input[0].reviewRef="other";return live;
    },
    allowed:async(i)=>{assert.equal(i.authorityEpoch,"session-epoch-1");live=false;return true;}
  },policy);
  assert.deepEqual(await runner.run(mutable,input),{status:"unavailable"});
  assert.equal(f.calls.length,0);
});
test("invalid identity, cross scope and shared connection fail closed",async()=>{
  const f=fixture(),runner=createLtvReceiptExecution(f.reader,f.budget,allow,policy);
  assert.deepEqual(await runner.run({...identity,authorityEpoch:""},[intent]),{status:"unavailable"});
  assert.deepEqual(await runner.run(identity,[{...intent,scopeId:"other"}]),{status:"unavailable"});
  assert.deepEqual(await createLtvReceiptExecution(f.reader,f.reader,allow,policy).run(identity,[intent]),{status:"unavailable"});
  assert.throws(()=>createLtvReceiptExecution(f.reader,f.budget,allow,{...policy,maxInFlight:0}));
  assert.equal(f.calls.length,0);
});
test("budget rejection does not query receipt lane and releases slot",async()=>{
  const f=fixture();f.denyBudget();
  const runner=createLtvReceiptExecution(f.reader,f.budget,allow,policy);
  assert.deepEqual(await runner.run(identity,[intent]),{status:"unavailable"});
  assert.deepEqual(await runner.run(identity,[intent]),{status:"unavailable"});
  assert.equal(f.calls.filter(c=>c.includes("reserve_ltv_receipt_budget")).length,2);
  assert.equal(f.calls.some(c=>c.startsWith("reader:")),false);
});
