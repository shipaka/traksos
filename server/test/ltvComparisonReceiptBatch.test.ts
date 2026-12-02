import {test} from "node:test";
import assert from "node:assert/strict";
import type {Db,Queryable} from "../src/db/index.ts";
import type {LtvComparisonReceiptIntent} from "../src/services/ltvComparisonReceipt.ts";
import {reconcileLtvComparisonReceipts,type LtvComparisonBatchAccess} from "../src/ops/ltvComparisonReceiptBatch.ts";
const a={scopeId:"scope",expectedGeneration:"7",reviewRef:"r8",bundleId:"b8"};
const b={scopeId:"scope",expectedGeneration:"8",reviewRef:"r9",bundleId:null};
const admission={reserve:async()=>true};
const allow:LtvComparisonBatchAccess={allowed:async()=>true,allowedBatch:async()=>true};
function fixture(){
  const calls:unknown[][]=[];
  let missing=false;
  const q={
    async query<T>():Promise<T[]>{return [];},
    async one<T>(sql:string,params:unknown[]=[]):Promise<T|null>{
      if(sql.includes("pg_is_in_recovery"))return {primary:true} as T;
      calls.push(params);
      return {generation:missing&&params[3]==="r9"?null:String(BigInt(String(params[1]))+1n)} as T;
    }
  } as Queryable;
  const db={driver:"pg",tx:async<T>(fn:(q:Queryable)=>Promise<T>)=>fn(q)} as Db;
  return {db,calls,missing:()=>{missing=true;}};
}
test("ordered historical results retain null stop intent without writes",async()=>{
  const f=fixture();
  assert.deepEqual(await reconcileLtvComparisonReceipts(f.db,[a,b],allow,2,admission),
    {status:"observed",receipts:[{status:"recorded",generation:"8"},{status:"recorded",generation:"9"}]});
  assert.deepEqual(f.calls,[["scope","7","b8","r8"],["scope","8",null,"r9"]]);
});
test("missing receipt is inconclusive, not a failed command",async()=>{
  const f=fixture();f.missing();
  assert.deepEqual(await reconcileLtvComparisonReceipts(f.db,[a,b],allow,2,admission),
    {status:"observed",receipts:[{status:"recorded",generation:"8"},{status:"not_confirmed"}]});
});
test("cross scope, duplicate ref, generation or bundle block before database access",async()=>{
  const f=fixture();
  for(const other of [{...b,scopeId:"other"},{...b,reviewRef:a.reviewRef},
    {...b,expectedGeneration:a.expectedGeneration},{...b,bundleId:a.bundleId},a]){
    assert.deepEqual(await reconcileLtvComparisonReceipts(f.db,[a,other],allow,2,admission),{status:"unavailable"});
  }
  assert.equal(f.calls.length,0);
});
test("invalid size, limit, or intent blocks before authorization",async()=>{
  const f=fixture();let auth=0;
  const access={...allow,allowedBatch:async()=>{auth++;return true;}};
  for(const limit of [0,1,26,1.5,NaN])
    assert.deepEqual(await reconcileLtvComparisonReceipts(f.db,[a,b],access,limit,admission),{status:"unavailable"});
  for(const generation of ["00","-1","9223372036854775807","x"])
    assert.deepEqual(await reconcileLtvComparisonReceipts(f.db,[{...a,expectedGeneration:generation}],access,2,admission),{status:"unavailable"});
  assert.deepEqual(await reconcileLtvComparisonReceipts(f.db,[],access,2,admission),{status:"unavailable"});
  assert.equal(auth,0);assert.equal(f.calls.length,0);
});
test("any initial item denial blocks all database reads",async()=>{
  const f=fixture();
  assert.deepEqual(await reconcileLtvComparisonReceipts(f.db,[a,b],
    {...allow,allowed:async i=>i.reviewRef!=="r9"},2,admission),{status:"unavailable"});
  assert.equal(f.calls.length,0);
});
test("batch revocation after reads discards all historical results",async()=>{
  const f=fixture();
  const access={...allow,allowedBatch:async()=>f.calls.length<2};
  assert.deepEqual(await reconcileLtvComparisonReceipts(f.db,[a,b],access,2,admission),{status:"unavailable"});
  assert.equal(f.calls.length,2);
});
test("final per-item revocation discards previously observed results",async()=>{
  const f=fixture();
  const access={...allow,allowed:async(i:LtvComparisonReceiptIntent)=>i.reviewRef!=="r8"||f.calls.length<2};
  assert.deepEqual(await reconcileLtvComparisonReceipts(f.db,[a,b],access,2,admission),{status:"unavailable"});
});
test("caller edits cannot change prepared batch or order",async()=>{
  const f=fixture(),input:LtvComparisonReceiptIntent[]=[{...a},{...b}];
  const access={...allow,allowedBatch:async(items:readonly LtvComparisonReceiptIntent[])=>{
    assert.equal(items[0].reviewRef,"r8");assert.equal(items.length,2);
    input.splice(0,2,{...a,scopeId:"other"});return true;
  }};
  assert.equal((await reconcileLtvComparisonReceipts(f.db,input,access,2,admission)).status,"observed");
  assert.deepEqual(f.calls,[["scope","7","b8","r8"],["scope","8",null,"r9"]]);
});

test("admission denial prevents receipt reads even with valid authority",async()=>{
  const f=fixture();let calls=0;
  assert.deepEqual(await reconcileLtvComparisonReceipts(f.db,[a,b],allow,2,{reserve:async items=>{
    calls++;assert.equal(items.length,2);return false;
  }}),{status:"unavailable"});
  assert.equal(calls,1);assert.equal(f.calls.length,0);
});
test("permission lost after admission prevents receipt reads",async()=>{
  const f=fixture();let admitted=false;
  const access={...allow,allowedBatch:async()=>!admitted};
  assert.deepEqual(await reconcileLtvComparisonReceipts(f.db,[a,b],access,2,{reserve:async()=>{
    admitted=true;return true;
  }}),{status:"unavailable"});
  assert.equal(f.calls.length,0);
});
