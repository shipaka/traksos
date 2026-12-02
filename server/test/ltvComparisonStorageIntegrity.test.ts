import {test} from "node:test";
import assert from "node:assert/strict";
import type {Db,Queryable} from "../src/db/index.ts";
import {inspectLtvComparisonStorage,inspectLtvComparisonStorageInSnapshot} from "../src/ops/ltvComparisonStorageIntegrity.ts";

function fixture(answer:(sql:string,args:unknown[])=>unknown=()=>true){
  const calls:{sql:string;args:unknown[]}[]=[];
  let transactions=0;
  const q={async query<T>(sql:string,args:unknown[]=[]):Promise<T[]>{
    calls.push({sql,args});
    if(sql.startsWith("set "))return [];
    const value=answer(sql,args);
    return (value===null?[]:[{ok:value}]) as T[];
  }} as Queryable;
  const db={driver:"pg",tx:async<T>(fn:(q:Queryable)=>Promise<T>)=>{transactions++;return fn(q);}} as Db;
  return {q,db,calls,count:()=>transactions};
}
test("fixed Q/R inventory inspects five relations in one read-only transaction",async()=>{
  const f=fixture();
  assert.deepEqual(await inspectLtvComparisonStorage(f.db,"ltv_owner"),
    {status:"catalog_matches",relations:5,columns:50,keyConstraints:12,immutableTriggers:4});
  assert.equal(f.count(),1);
  assert.equal(f.calls[0].sql,"set transaction isolation level repeatable read, read only");
  assert.equal(f.calls.length,18);
  const shapes=f.calls.filter(c=>c.sql.includes("atthasdef"));
  assert.equal(shapes.length,5);
  const events=shapes.find(c=>c.args[0]==="ltv_security.ltv_comparison_events")!;
  const columns=JSON.parse(String(events.args[3]));
  assert.deepEqual(columns[1],["generation","int8",true,false]);
  assert.deepEqual(columns[2],["bundle_id","text",false,false]);
  assert.deepEqual(columns[11],["recorded_at","timestamptz",true,true]);
  const view=shapes.find(c=>c.args[0]==="ltv_security.current_ltv_comparison")!;
  assert.equal(view.args[2],"v");
  assert.ok(JSON.parse(String(view.args[3])).every((c:unknown[])=>c[2]===false));
});
test("key inventory includes composite scope foreign keys and exact unique reference",async()=>{
  const f=fixture();await inspectLtvComparisonStorage(f.db,"ltv_owner");
  const check=f.calls.find(c=>c.sql.includes("with rel as")&&c.args[0]==="ltv_security.ltv_comparison_events")!;
  const keys=JSON.parse(String(check.args[1]));
  assert.deepEqual(keys,[{kind:"p",columns:["scope_id","generation"],target:null,targetColumns:[]},
    {kind:"u",columns:["bundle_id"],target:null,targetColumns:[]},
    {kind:"u",columns:["review_ref"],target:null,targetColumns:[]},
    {kind:"f",columns:["bundle_id","scope_id"],target:"ltv_comparison_bundles",targetColumns:["bundle_id","scope_id"]}]);
  assert.equal(check.args[2],11);
  assert.match(check.sql,/indisvalid/);
  assert.match(check.sql,/indimmediate/);
});
test("fixed trigger inventory includes four immutable statement triggers and none on view",async()=>{
  const f=fixture();await inspectLtvComparisonStorage(f.db,"ltv_owner");
  const triggers=f.calls.filter(c=>c.sql.includes("pg_trigger"));
  assert.equal(triggers.length,5);
  assert.deepEqual(triggers.map(c=>c.args[1]),["ltv_comparison_bundle_immutable","ltv_comparison_event_immutable",
    "ltv_comparison_attestation_immutable","ltv_comparison_attestation_revocation_immutable",null]);
  assert.match(triggers[0].sql,/tgtype=58/);
  assert.match(triggers[0].sql,/tgenabled='O'/);
});
test("missing or nonboolean relation shape blocks without proceeding to keys",async()=>{
  for(const answer of [null,false,"true"]){
    const f=fixture(sql=>sql.includes("atthasdef")?answer:true);
    assert.deepEqual(await inspectLtvComparisonStorage(f.db,"ltv_owner"),
      {status:"blocked",reason:"columns",object:"ltv_comparison_bundles"});
    assert.equal(f.calls.some(c=>c.sql.includes("with rel as")),false);
  }
});
test("unexpected key or disabled trigger blocks the relevant relation",async()=>{
  const k=fixture((sql,args)=>!(sql.includes("with rel as")&&args[0]==="ltv_security.ltv_comparison_events"));
  assert.deepEqual(await inspectLtvComparisonStorage(k.db,"ltv_owner"),
    {status:"blocked",reason:"keys",object:"ltv_comparison_events"});
  const t=fixture((sql,args)=>!(sql.includes("pg_trigger")&&args[0]==="ltv_security.ltv_comparison_attestations"));
  assert.deepEqual(await inspectLtvComparisonStorage(t.db,"ltv_owner"),
    {status:"blocked",reason:"trigger",object:"ltv_comparison_attestations"});
});
test("snapshot helper rejects invalid owner, replica and mini DB fail closed",async()=>{
  const f=fixture(sql=>!sql.includes("pg_is_in_recovery"));
  assert.deepEqual(await inspectLtvComparisonStorageInSnapshot(f.q,"pg_monitor"),{status:"blocked",reason:"configuration"});
  assert.equal(f.calls.length,0);
  assert.deepEqual(await inspectLtvComparisonStorage(f.db,"ltv_owner"),{status:"blocked",reason:"database"});
  assert.equal(f.calls.length,3);
  assert.deepEqual(await inspectLtvComparisonStorage({...f.db,driver:"mini"},"ltv_owner"),{status:"blocked",reason:"database"});
});
test("catalog error does not disclose raw diagnostics",async()=>{
  const f=fixture(()=>{throw Error("private catalog detail");});
  assert.deepEqual(await inspectLtvComparisonStorage(f.db,"ltv_owner"),{status:"blocked",reason:"database"});
});
