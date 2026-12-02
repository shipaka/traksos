import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import type {Db,Queryable} from "../src/db/index.ts";
import {ltvComparisonFunctionManifest as manifest} from "../src/ops/ltvComparisonFunctionManifest.ts";
import {inspectLtvComparisonFunctionIntegrity} from "../src/ops/ltvComparisonFunctionIntegrity.ts";

function fixture(response:(sql:string,args:unknown[])=>{ok:unknown}[]=()=>[{ok:true}]){
  const calls:{sql:string;args:unknown[]}[]=[];
  const q={
    async query<T>(sql:string,args:unknown[]=[]):Promise<T[]>{
      calls.push({sql,args});
      return (sql.startsWith("set ")?[]:response(sql,args)) as T[];
    }
  } as Queryable;
  const db={driver:"pg",tx:async<T>(fn:(q:Queryable)=>Promise<T>)=>fn(q)} as Db;
  return {db,calls};
}
test("manifest has ten unique fixed functions matching candidate SQL source",()=>{
  assert.equal(manifest.length,10);
  assert.equal(new Set(manifest.map(e=>e.signature)).size,10);
  assert.equal(new Set(manifest.map(e=>e.name)).size,10);
  for(const entry of manifest){
    const text=readFileSync(new URL("../../"+entry.source,import.meta.url),"utf8");
    const pattern=/create (?:or replace )?function ltv_security\.(\w+)\(([\s\S]*?)\)\s*returns\s+(\w+)\s+language\s+(\w+)\s+security definer set search_path=pg_catalog,pg_temp as \$\$([\s\S]*?)\$\$;/gi;
    const match=[...text.matchAll(pattern)].find(m=>m[1]===entry.name);
    assert.ok(match);
    const args=match[2].split(",").map(a=>a.trim().split(/\s+/));
    assert.deepEqual(args.map(a=>a[0]),entry.argNames);
    assert.equal("ltv_security."+entry.name+"("+args.map(a=>a[1]).join(",")+")",entry.signature);
    assert.equal(match[3],entry.resultType);
    assert.equal(match[4],entry.language);
    assert.equal(match[5],entry.body);
  }
});
test("primary catalog inspection sends exact bodies and parameters only",async()=>{
  const f=fixture();
  assert.deepEqual(await inspectLtvComparisonFunctionIntegrity(f.db,"ltv_owner"),{status:"catalog_matches",functions:10});
  assert.equal(f.calls[0].sql,"set transaction isolation level repeatable read, read only");
  const checks=f.calls.slice(3);
  assert.equal(checks.length,10);
  checks.forEach((c,i)=>{
    const e=manifest[i];
    assert.deepEqual(c.args,[e.signature,"ltv_owner",[...e.argNames],e.resultType,e.language,e.body,e.name]);
    assert.match(c.sql,/count\(\*\)=1/);
    assert.match(c.sql,/convert_to\(p.prosrc,'UTF8'\)/);
    assert.ok(!c.sql.includes(e.body));
  });
});
test("missing, changed or unexpected overloaded function blocks",async()=>{
  for(const response of [[],[{ok:false}],[{ok:null}],[{ok:true},{ok:true}]]){
    const f=fixture((sql,args)=>args[6]==="stop_ltv_comparison"?response:[{ok:true}]);
    assert.deepEqual(await inspectLtvComparisonFunctionIntegrity(f.db,"ltv_owner"),
      {status:"blocked",reason:"function",object:"stop_ltv_comparison"});
    assert.equal(f.calls.some(c=>c.args[6]==="publish_ltv_comparison_bundle"),false);
  }
});
test("replica does not inspect function bodies",async()=>{
  const f=fixture(sql=>[{ok:!sql.includes("pg_is_in_recovery")}]);
  assert.deepEqual(await inspectLtvComparisonFunctionIntegrity(f.db,"ltv_owner"),{status:"blocked",reason:"database"});
  assert.equal(f.calls.length,3);
});
test("invalid role and mini database are denied without queries",async()=>{
  const f=fixture();
  for(const owner of ["pg_monitor","public","a;b",""])
    assert.deepEqual(await inspectLtvComparisonFunctionIntegrity(f.db,owner),{status:"blocked",reason:"configuration"});
  assert.deepEqual(await inspectLtvComparisonFunctionIntegrity({...f.db,driver:"mini"},"ltv_owner"),{status:"blocked",reason:"database"});
  assert.equal(f.calls.length,0);
});
test("catalog errors do not disclose SQL or role details",async()=>{
  const f=fixture(()=>{throw Error("private catalog detail");});
  assert.deepEqual(await inspectLtvComparisonFunctionIntegrity(f.db,"ltv_owner"),{status:"blocked",reason:"database"});
});
