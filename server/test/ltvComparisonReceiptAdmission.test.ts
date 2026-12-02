import {test} from "node:test";
import assert from "node:assert/strict";
import type {Db,Queryable} from "../src/db/index.ts";
import {createLtvComparisonReceiptAdmission} from "../src/services/ltvComparisonReceiptAdmission.ts";
const identity={scopeId:"scope",actorDigest:"a".repeat(64)};
const intent={scopeId:"scope",expectedGeneration:"7",reviewRef:"r8",bundleId:"b8"};
function fixture(){
  let primary=true,reserved:unknown=true,error=false;
  const calls:{sql:string;params:unknown[]}[]=[];
  const q={
    async query<T>(sql:string,params:unknown[]=[]):Promise<T[]>{calls.push({sql,params});return [];},
    async one<T>(sql:string,params:unknown[]=[]):Promise<T|null>{
      calls.push({sql,params});
      if(error)throw Error("connection lost");
      return (sql.includes("pg_is_in_recovery")?{primary}:{reserved}) as T;
    }
  } as Queryable;
  const db={driver:"pg",tx:async<T>(fn:(q:Queryable)=>Promise<T>)=>fn(q)} as Db;
  return {db,calls,replica:()=>{primary=false;},setReserved:(v:unknown)=>{reserved=v;},fail:()=>{error=true;}};
}
test("fixed actor and exact item cost, bounded statements and lock",async()=>{
  const f=fixture(),a=createLtvComparisonReceiptAdmission(f.db,identity);
  assert.equal(await a.reserve([intent,{...intent,reviewRef:"r9"}]),true);
  assert.equal(f.calls[0].sql,"set local statement_timeout = '5s'");
  assert.equal(f.calls[1].sql,"set local lock_timeout = '2s'");
  assert.deepEqual(f.calls.at(-1)?.params,[identity.actorDigest,2]);
});
test("malformed identity, foreign scope and invalid batch size fail closed",async()=>{
  const f=fixture();
  assert.throws(()=>createLtvComparisonReceiptAdmission(f.db,{...identity,actorDigest:"bad"}));
  const a=createLtvComparisonReceiptAdmission(f.db,identity);
  for(const rows of [[],[{...intent,scopeId:"other"}],Array(26).fill(intent)])
    assert.equal(await a.reserve(rows),false);
  assert.equal(f.calls.length,0);
});
test("denied or nonboolean budget reply is never accepted",async()=>{
  const f=fixture(),a=createLtvComparisonReceiptAdmission(f.db,identity);
  for(const v of [false,null,1,"true"]){
    f.setReserved(v);assert.equal(await a.reserve([intent]),false);
  }
});
test("replica, non-PG and database exception deny",async()=>{
  const f=fixture(),a=createLtvComparisonReceiptAdmission(f.db,identity);
  f.replica();assert.equal(await a.reserve([intent]),false);
  assert.equal(f.calls.some(c=>c.sql.includes("reserve_ltv_receipt_budget")),false);
  const g=fixture();g.fail();
  assert.equal(await createLtvComparisonReceiptAdmission(g.db,identity).reserve([intent]),false);
  assert.equal(await createLtvComparisonReceiptAdmission({...g.db,driver:"mini"},identity).reserve([intent]),false);
});
test("identity captured at composition cannot be edited mid-flight",async()=>{
  const f=fixture(),mutable={...identity};
  const a=createLtvComparisonReceiptAdmission(f.db,mutable);
  mutable.scopeId="other";mutable.actorDigest="b".repeat(64);
  assert.equal(await a.reserve([intent]),true);
  assert.deepEqual(f.calls.at(-1)?.params,[identity.actorDigest,1]);
});
