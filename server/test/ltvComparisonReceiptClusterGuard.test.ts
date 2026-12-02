import {test} from "node:test";
import assert from "node:assert/strict";
import type {Db,Queryable} from "../src/db/index.ts";
import {createLtvReceiptClusterGuard} from "../src/services/ltvComparisonReceiptClusterGuard.ts";
const actor="a".repeat(64);
function fixture(){
  let slot:unknown=1,backend:unknown=42,held:unknown=true,failCheck=false;
  const calls:{sql:string;params:unknown[]}[]=[];
  const q={
    async query<T>(sql:string,params:unknown[]=[]):Promise<T[]>{calls.push({sql,params});return [];},
    async one<T>(sql:string,params:unknown[]=[]):Promise<T|null>{
      calls.push({sql,params});
      if(sql.includes("acquire_ltv_receipt_slot"))return {slot,backend} as T;
      if(failCheck)throw Error("guard connection lost");
      return {ok:held} as T;
    }
  } as Queryable;
  const db={driver:"pg",tx:async<T>(fn:(q:Queryable)=>Promise<T>)=>fn(q)} as Db;
  return {db,q,calls,setSlot:(v:unknown)=>{slot=v;},setBackend:(v:unknown)=>{backend=v;},
    setHeld:(v:unknown)=>{held=v;},fail:()=>{failCheck=true;}};
}
test("exact actor, slot and backend are fenced around callback",async()=>{
  const f=fixture(),guard=createLtvReceiptClusterGuard(f.db);
  assert.equal(await guard.run(actor,()=>true,async held=>{
    assert.equal(await held(),true);return "result";
  }),"result");
  assert.deepEqual(f.calls.find(c=>c.sql.includes("acquire_ltv_receipt_slot"))?.params,[actor]);
  assert.equal(f.calls.filter(c=>c.sql.includes("holds_ltv_receipt_slot")).length,3);
  assert.deepEqual(f.calls.at(-1)?.params,[actor,1,42]);
});
test("no slot or invalid slot/backend never invokes work",async()=>{
  const f=fixture(),guard=createLtvReceiptClusterGuard(f.db);let work=0;
  for(const slot of [null,0,17,"1"]){
    f.setSlot(slot);assert.equal(await guard.run(actor,()=>true,async()=>++work),null);
  }
  f.setSlot(1);f.setBackend(0);
  assert.equal(await guard.run(actor,()=>true,async()=>++work),null);
  assert.equal(work,0);
});
test("loss of lock is sticky even if subsequent reply could become true",async()=>{
  const f=fixture(),guard=createLtvReceiptClusterGuard(f.db);
  assert.equal(await guard.run(actor,()=>true,async held=>{
    f.setHeld(false);assert.equal(await held(),false);
    const count=f.calls.length;f.setHeld(true);
    assert.equal(await held(),false);assert.equal(f.calls.length,count);return "secret";
  }),null);
});
test("guard connection failure discards work result",async()=>{
  const f=fixture();
  assert.equal(await createLtvReceiptClusterGuard(f.db).run(actor,()=>true,async()=>{
    f.fail();return "secret";
  }),null);
});
test("transaction callback retry cannot execute work twice or disclose prior result",async()=>{
  const f=fixture();let work=0;
  const retry={...f.db,tx:async<T>(fn:(q:Queryable)=>Promise<T>)=>{
    await fn(f.q);return fn(f.q);
  }} as Db;
  assert.equal(await createLtvReceiptClusterGuard(retry).run(actor,()=>true,async()=>++work),null);
  assert.equal(work,1);
});
test("uncertain commit outcome never discloses result",async()=>{
  const f=fixture();
  const failCommit={...f.db,tx:async<T>(fn:(q:Queryable)=>Promise<T>)=>{
    await fn(f.q);throw Error("commit acknowledgement lost");
  }} as Db;
  assert.equal(await createLtvReceiptClusterGuard(failCommit).run(actor,()=>true,async()=>1),null);
});
test("expired request, malformed actor and mini driver reject without queries",async()=>{
  const f=fixture(),guard=createLtvReceiptClusterGuard(f.db);
  assert.equal(await guard.run(actor,()=>false,async()=>1),null);
  assert.equal(await guard.run("bad",()=>true,async()=>1),null);
  assert.equal(await createLtvReceiptClusterGuard({...f.db,driver:"mini"}).run(actor,()=>true,async()=>1),null);
  assert.equal(f.calls.length,0);
});
