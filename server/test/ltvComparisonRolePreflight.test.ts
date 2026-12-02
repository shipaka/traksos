import {test} from "node:test";
import assert from "node:assert/strict";
import type {Db,Queryable} from "../src/db/index.ts";
import {inspectLtvComparisonRoles,type LtvComparisonRoles} from "../src/ops/ltvComparisonRolePreflight.ts";

const roles:LtvComparisonRoles={owner:"ltv_owner",publisher:"ltv_publisher",reviewer:"ltv_reviewer",
  selector:"ltv_selector",revoker:"ltv_revoker",reader:"ltv_reader",app:"ordinary_app"};
function fixture(fail:(sql:string,params:unknown[])=>unknown=()=>true){
  const calls:{sql:string;params:unknown[]}[]=[];
  const q={
    async query<T>(sql:string,params:unknown[]=[]):Promise<T[]>{
      calls.push({sql,params});
      if(sql.startsWith("set "))return [];
      const value=fail(sql,params);
      return (value===null?[]:[{ok:value}]) as T[];
    }
  } as Queryable;
  const db={driver:"pg",tx:async<T>(fn:(q:Queryable)=>Promise<T>)=>fn(q)} as Db;
  return {db,calls};
}
test("fixed inventory checks exactly ten functions and five relations in read-only transaction",async()=>{
  const f=fixture();
  assert.deepEqual(await inspectLtvComparisonRoles(f.db,roles),{status:"catalog_matches",functions:10,relations:5});
  assert.equal(f.calls[0].sql,"set transaction isolation level repeatable read, read only");
  assert.equal(f.calls[1].sql,"set local statement_timeout = '5s'");
  const checked=f.calls.filter(c=>c.sql.includes("to_regprocedure"));
  assert.equal(checked.length,10);
  const allow=(name:string)=>checked.find(c=>String(c.params[0]).includes(name))?.params[3];
  assert.deepEqual(allow("read_ltv_comparison_pin"),["ltv_reader"]);
  assert.deepEqual(allow("select_ltv_comparison"),["ltv_selector"]);
  assert.deepEqual(allow("stop_ltv_comparison"),["ltv_revoker"]);
  assert.deepEqual(allow("lock_ltv_comparison_ingress"),[]);
  assert.deepEqual(allow("next_ltv_comparison_generation"),[]);
  assert.deepEqual(allow("publish_ltv_comparison_bundle"),["ltv_publisher"]);
  assert.deepEqual(allow("attest_ltv_comparison_bundle"),["ltv_reviewer"]);
  assert.deepEqual(allow("revoke_ltv_comparison_bundle"),["ltv_revoker"]);
  assert.equal(f.calls.filter(c=>c.sql.includes("to_regclass")).length,5);
});
test("duplicate or malformed role names never query database",async()=>{
  const f=fixture();
  for(const invalid of [{...roles,reader:roles.owner},{...roles,app:"pg_read_all_data"},
    {...roles,owner:"Bad-Name"}])
    assert.deepEqual(await inspectLtvComparisonRoles(f.db,invalid),{status:"blocked",reason:"configuration"});
  assert.equal(f.calls.length,0);
});
test("replica and mini driver are not accepted",async()=>{
  const f=fixture(sql=>!sql.includes("pg_is_in_recovery"));
  assert.deepEqual(await inspectLtvComparisonRoles(f.db,roles),{status:"blocked",reason:"database"});
  assert.equal(f.calls.length,3);
  assert.deepEqual(await inspectLtvComparisonRoles({...f.db,driver:"mini"},roles),{status:"blocked",reason:"database"});
});
test("dangerous role or schema state blocks subsequent function reads",async()=>{
  const role=fixture(sql=>!sql.includes("with wanted"));
  assert.deepEqual(await inspectLtvComparisonRoles(role.db,roles),{status:"blocked",reason:"role"});
  const schema=fixture(sql=>!sql.includes("pg_namespace"));
  assert.deepEqual(await inspectLtvComparisonRoles(schema.db,roles),{status:"blocked",reason:"schema"});
  assert.equal(schema.calls.some(c=>c.sql.includes("to_regprocedure")),false);
});
test("missing or nonboolean protected function blocks with fixed object label",async()=>{
  for(const bad of [null,"true",false]){
    const f=fixture((sql,params)=>String(params[0]).includes("next_ltv_comparison_generation")?bad:true);
    assert.deepEqual(await inspectLtvComparisonRoles(f.db,roles),
      {status:"blocked",reason:"function",object:"next_ltv_comparison_generation(text,bigint)"});
  }
});
test("direct table access blocks and does not expose role names",async()=>{
  const f=fixture((sql,params)=>String(params[0])==="ltv_security.ltv_comparison_events"?false:true);
  const result=await inspectLtvComparisonRoles(f.db,roles);
  assert.deepEqual(result,{status:"blocked",reason:"relation",object:"ltv_comparison_events"});
  assert.equal(JSON.stringify(result).includes("ordinary_app"),false);
  assert.ok(f.calls.some(c=>c.sql.includes("has_any_column_privilege")));
});
test("database error returns generic unavailable without exposing raw message",async()=>{
  const f=fixture(()=>{throw Error("private connection detail");});
  assert.deepEqual(await inspectLtvComparisonRoles(f.db,roles),{status:"blocked",reason:"database"});
});
