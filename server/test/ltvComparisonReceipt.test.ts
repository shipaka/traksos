import {test} from "node:test";
import assert from "node:assert/strict";
import type {Db,Queryable} from "../src/db/index.ts";
import {readLtvComparisonReceipt,type LtvComparisonReceiptIntent} from "../src/services/ltvComparisonReceipt.ts";
const intent:LtvComparisonReceiptIntent={scopeId:"scope",expectedGeneration:"7",reviewRef:"review-8",bundleId:"bundle-8"};
const denied={status:"not_confirmed"};
function fixture(){
  let generation:unknown="8",primary=true,fail=false;
  const calls:{sql:string;params?:unknown[]}[]=[];
  const q={
    async query<T>(sql:string,params?:unknown[]):Promise<T[]>{calls.push({sql,params});return [];},
    async one<T>(sql:string,params?:unknown[]):Promise<T|null>{
      calls.push({sql,params});if(fail)throw Error("transport lost");
      return (sql.includes("pg_is_in_recovery")?{primary}:{generation}) as T;
    }
  } as Queryable;
  const db={...q,driver:"pg",tx:async<T>(fn:(q:Queryable)=>Promise<T>)=>fn(q)} as Db;
  return {db,calls,setGeneration:(x:unknown)=>{generation=x;},replica:()=>{primary=false;},fail:()=>{fail=true;}};
}
const allow={allowed:async()=>true};
test("historical exact selection is only a recorded receipt",async()=>{
  const f=fixture();
  assert.deepEqual(await readLtvComparisonReceipt(f.db,intent,allow),{status:"recorded",generation:"8"});
  assert.deepEqual(f.calls.at(-1)?.params,["scope","7","bundle-8","review-8"]);
  assert.ok(f.calls.some(x=>x.sql==="set transaction read only"));
});
test("stop uses null bundle and preserves bigint generation",async()=>{
  const f=fixture();f.setGeneration("9223372036854775807");
  assert.deepEqual(await readLtvComparisonReceipt(f.db,{...intent,bundleId:null,
    expectedGeneration:"9223372036854775806"},allow),{status:"recorded",generation:"9223372036854775807"});
  assert.deepEqual(f.calls.at(-1)?.params,["scope","9223372036854775806",null,"review-8"]);
});
test("missing, malformed and different generation remain unconfirmed",async()=>{
  const f=fixture();
  for(const v of [null,8,"08","9","0","999999999999999999999"]){
    f.setGeneration(v);assert.deepEqual(await readLtvComparisonReceipt(f.db,intent,allow),denied);
  }
});
test("invalid inputs do not query or invoke authority",async()=>{
  const f=fixture();let auth=0;
  for(const patch of [{expectedGeneration:"07"},{expectedGeneration:"9223372036854775807"},
    {reviewRef:""},{scopeId:"foreign scope"},{bundleId:""}]){
    assert.deepEqual(await readLtvComparisonReceipt(f.db,{...intent,...patch},{allowed:async()=>{auth++;return true;}}),denied);
  }
  assert.equal(auth,0);assert.equal(f.calls.length,0);
});
test("historical authority is required before and after read",async()=>{
  const f=fixture();let n=0;
  assert.deepEqual(await readLtvComparisonReceipt(f.db,intent,{allowed:async()=>false}),denied);
  assert.equal(f.calls.length,0);
  assert.deepEqual(await readLtvComparisonReceipt(f.db,intent,{allowed:async()=>++n===1}),denied);
  assert.equal(n,2);
});
test("replica and errors never confirm or write",async()=>{
  const f=fixture();f.replica();
  assert.deepEqual(await readLtvComparisonReceipt(f.db,intent,allow),denied);
  assert.equal(f.calls.some(x=>x.sql.includes("read_ltv_comparison_receipt")),false);
  const g=fixture();g.fail();
  assert.deepEqual(await readLtvComparisonReceipt(g.db,intent,allow),denied);
});
test("exact intent snapshot survives caller mutation",async()=>{
  const f=fixture();const input={...intent};let n=0;
  assert.deepEqual(await readLtvComparisonReceipt(f.db,input,{allowed:async x=>{
    assert.equal(x.scopeId,"scope");assert.equal(x.reviewRef,"review-8");
    if(++n===1){input.scopeId="other";input.reviewRef="other";}
    return true;
  }}),{status:"recorded",generation:"8"});
  assert.equal(n,2);assert.deepEqual(f.calls.at(-1)?.params,["scope","7","bundle-8","review-8"]);
});
