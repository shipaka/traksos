import {test} from "node:test";
import assert from "node:assert/strict";
import type {Db,Queryable} from "../src/db/index.ts";
import type {LtvComparisonRoles} from "../src/ops/ltvComparisonRolePreflight.ts";
import {createLtvComparisonCatalogPreflight,type LtvCatalogIdentity} from "../src/ops/ltvComparisonCatalogPreflight.ts";
const roles:LtvComparisonRoles={owner:"ltv_owner",publisher:"ltv_pub",reviewer:"ltv_review",
  selector:"ltv_select",revoker:"ltv_revoke",reader:"ltv_read",app:"ordinary_app"};
const identity:LtvCatalogIdentity={database:"traksos",login:"ltv_inspector",effectiveRole:"ltv_inspector"};
function fixture(answer:(sql:string,args:unknown[])=>unknown=()=>true){
  const calls:{sql:string;args:unknown[]}[]=[];
  let transactions=0;
  const q={async query<T>(sql:string,args:unknown[]=[]):Promise<T[]>{
    calls.push({sql,args});
    return (sql.startsWith("set ")?[]:[{ok:answer(sql,args)}]) as T[];
  }} as Queryable;
  const db={driver:"pg",tx:async<T>(fn:(q:Queryable)=>Promise<T>)=>{transactions++;return fn(q);}} as Db;
  return {db,calls,count:()=>transactions};
}
test("T, U and W share exactly one read-only transaction and identity pin",async()=>{
  const f=fixture();let auth=0;
  const p=createLtvComparisonCatalogPreflight(f.db,identity,roles,{allowed:async()=>{auth++;return true;}});
  assert.deepEqual(await p.inspect(),{status:"catalog_matches",functions:10,relations:5,columns:50,keyConstraints:12,immutableTriggers:4});
  assert.equal(f.count(),1);
  assert.equal(auth,3);
  assert.equal(f.calls[0].sql,"set transaction isolation level repeatable read, read only");
  assert.equal(f.calls.filter(c=>c.sql.includes("current_database")).length,2);
  assert.equal(f.calls.filter(c=>c.sql.includes("to_regprocedure")).length,20);
  assert.equal(f.calls.filter(c=>c.sql.includes("to_regclass")).length,20);
  assert.equal(f.calls.filter(c=>c.sql.includes("atthasdef")).length,5);
  assert.equal(f.calls.filter(c=>c.sql.includes("pg_trigger")).length,5);
  assert.deepEqual(f.calls[3].args,["traksos","ltv_inspector","ltv_inspector"]);
});
test("mutable inputs cannot change pinned configuration",async()=>{
  const f=fixture(),i={...identity},r={...roles};
  const p=createLtvComparisonCatalogPreflight(f.db,i,r,{allowed:async(pin,rolePin)=>{
    assert.equal(pin.login,"ltv_inspector");assert.equal(rolePin.owner,"ltv_owner");return true;
  }});
  i.login="another";r.owner="another_owner";
  assert.equal((await p.inspect()).status,"catalog_matches");
});
test("initial identity mismatch prevents any ACL reads",async()=>{
  const f=fixture(sql=>!sql.includes("current_database"));
  const p=createLtvComparisonCatalogPreflight(f.db,identity,roles,{allowed:async()=>true});
  assert.deepEqual(await p.inspect(),{status:"blocked",reason:"identity"});
  assert.equal(f.calls.length,4);
});
test("ACL failure short circuits integrity and final authorization hides diagnostic",async()=>{
  const f=fixture(sql=>!sql.includes("with wanted"));let auth=0;
  const p=createLtvComparisonCatalogPreflight(f.db,identity,roles,{allowed:async()=>++auth<3});
  assert.deepEqual(await p.inspect(),{status:"blocked",reason:"authority"});
  assert.equal(f.calls.some(c=>c.sql.includes("convert_to(p.prosrc")),false);
});
test("body mismatch is never accepted by a successful role check",async()=>{
  const f=fixture(sql=>!sql.includes("convert_to(p.prosrc"));
  const p=createLtvComparisonCatalogPreflight(f.db,identity,roles,{allowed:async()=>true});
  assert.deepEqual(await p.inspect(),{status:"blocked",reason:"function",object:"read_ltv_comparison_pin"});
});
test("second identity check detects drift",async()=>{
  let pins=0;const f=fixture(sql=>!sql.includes("current_database")||++pins===1);
  const p=createLtvComparisonCatalogPreflight(f.db,identity,roles,{allowed:async()=>true});
  assert.deepEqual(await p.inspect(),{status:"blocked",reason:"identity"});
});
test("separate login required and unauthorized caller does not open a transaction",async()=>{
  const f=fixture();
  const bad=createLtvComparisonCatalogPreflight(f.db,{...identity,login:roles.owner,effectiveRole:roles.owner},roles,{allowed:async()=>true});
  assert.deepEqual(await bad.inspect(),{status:"blocked",reason:"configuration"});
  const p=createLtvComparisonCatalogPreflight(f.db,identity,roles,{allowed:async()=>false});
  assert.deepEqual(await p.inspect(),{status:"blocked",reason:"authority"});
  assert.equal(f.count(),0);
});
test("single flight and release after a blocked observation",async()=>{
  const f=fixture();let resolve!:(v:boolean)=>void;
  let first=true;
  const p=createLtvComparisonCatalogPreflight(f.db,identity,roles,{allowed:async()=>{
    if(!first)return true;first=false;return new Promise<boolean>(r=>{resolve=r;});
  }});
  const pending=p.inspect();
  assert.deepEqual(await p.inspect(),{status:"blocked",reason:"busy"});
  resolve(false);
  assert.deepEqual(await pending,{status:"blocked",reason:"authority"});
  assert.equal((await p.inspect()).status,"catalog_matches");
});

test("storage column mismatch blocks otherwise valid ACL and function catalogs",async()=>{
  const f=fixture(sql=>!sql.includes("atthasdef"));
  const p=createLtvComparisonCatalogPreflight(f.db,identity,roles,{allowed:async()=>true});
  assert.deepEqual(await p.inspect(),{status:"blocked",reason:"columns",object:"ltv_comparison_bundles"});
  assert.equal(f.calls.filter(c=>c.sql.includes("current_database")).length,1);
  assert.equal(f.calls.some(c=>c.sql.includes("pg_trigger")),false);
});
test("storage keys and trigger mismatches preserve fixed object and reason",async()=>{
  const cases=[
    {needle:"with rel as",object:"ltv_comparison_events",reason:"keys"},
    {needle:"pg_trigger",object:"ltv_comparison_attestations",reason:"trigger"}
  ] as const;
  for(const c of cases){
    const f=fixture((sql,args)=>!(sql.includes(c.needle)&&args[0]==="ltv_security."+c.object));
    const p=createLtvComparisonCatalogPreflight(f.db,identity,roles,{allowed:async()=>true});
    assert.deepEqual(await p.inspect(),{status:"blocked",reason:c.reason,object:c.object});
    assert.equal(f.count(),1);
  }
});
test("storage diagnostic is discarded after operator permission is revoked",async()=>{
  const f=fixture(sql=>!sql.includes("pg_trigger"));let auth=0;
  const p=createLtvComparisonCatalogPreflight(f.db,identity,roles,{allowed:async()=>++auth<3});
  assert.deepEqual(await p.inspect(),{status:"blocked",reason:"authority"});
  assert.equal(auth,3);
  assert.ok(f.calls.some(c=>c.sql.includes("pg_trigger")));
});
