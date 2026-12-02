import {test} from "node:test";
import assert from "node:assert/strict";
import type {Db,Queryable} from "../src/db/index.ts";
import type {LtvCohortScope} from "../src/services/ltvCohortSnapshot.ts";
import {createLtvComparisonPg,collectLtvObservationComparisonPg} from "../src/services/ltvObservationComparisonPg.ts";
import {assembleLtvPaymentObservation} from "../src/services/ltvPaymentObservation.ts";
import {ltvObservationReviewCommitment} from "../src/services/ltvObservationReviewSource.ts";
import {ltvInventoryCommitment,type LtvInventory} from "../src/services/ltvInventoryReconciliation.ts";
const scope:LtvCohortScope={scopeId:"scope",releaseId:"release",methodologyRevision:"v1",currency:"RUB",
  cohortStart:"2026-10-01",cohortEnd:"2026-11-01",observedThrough:"2026-11-30"};
function fixture(){
  const o=assembleLtvPaymentObservation({scope,members:[]},"2026-12-01",[],[],[]);
  const i:LtvInventory={scope,revision:"i1",members:[],revenue:[],costs:[],
    descriptors:{membership:{sourceId:"m",revision:"m1",coverage:"partial"},
      revenue:{sourceId:"r",revision:"r1",coverage:"partial"},costs:{sourceId:"c",revision:"c1",coverage:"unknown"}}};
  const pin={scope,observationDigest:o.digest,generation:"1",validUntilMs:1000,reviewRevision:"r1",
    reviewDigest:ltvObservationReviewCommitment(o,o.digest,"r1",[]),reviewCount:0,
    inventoryRevision:"i1",inventoryDigest:ltvInventoryCommitment(i),memberCount:0,revenueCount:0,costCount:0};
  const calls:{sql:string;params?:unknown[]}[]=[];
  let primary=true;let permission=true;let reviewRows:unknown=[];let current:unknown=pin;
  const q={
    async query<T>(sql:string,params?:unknown[]):Promise<T[]>{calls.push({sql,params});return [];},
    async one<T>(sql:string,params?:unknown[]):Promise<T|null>{
      calls.push({sql,params});
      const v=sql.includes("pg_is_in_recovery")?{primary}:sql.includes("comparison_pin")?{value:current}:
        sql.includes("comparison_reviews")?{value:reviewRows}:{value:i};
      return v as T;
    }
  } as Queryable;
  const db={...q,driver:"pg",tx:async<T>(fn:(q:Queryable)=>Promise<T>)=>fn(q)} as Db;
  const access={allowed:async()=>permission};
  const p=createLtvComparisonPg(db,scope,o.digest,access);
  return {o,i,pin,calls,db,access,p,setPrimary:(v:boolean)=>{primary=v;},setPermission:(v:boolean)=>{permission=v;},
    setReviews:(v:unknown)=>{reviewRows=v;},setCurrent:(v:unknown)=>{current=v;}};
}
test("existing collector uses three independent pin reads and bounded fixed SQL",async()=>{
  const f=fixture(),r=await collectLtvObservationComparisonPg(f.db,f.o,f.o.digest,f.access,()=>100);
  if(r.status!=="compared")assert.fail(JSON.stringify(r));
  assert.equal(r.comparison.coverage,"partial");
  assert.equal(f.calls.filter(c=>c.sql.includes("comparison_pin")).length,3);
  assert.equal(f.calls.filter(c=>c.sql.includes("set transaction read only")).length,5);
  assert.equal(f.calls.filter(c=>c.sql.includes("statement_timeout")).length,5);
  const a=f.calls.find(c=>c.sql.includes("comparison_reviews"))!;
  assert.deepEqual(a.params?.slice(1),[f.o.digest,"r1",1]);
  const b=f.calls.find(c=>c.sql.includes("comparison_inventory"))!;
  assert.deepEqual(b.params?.slice(1),[f.o.digest,"i1",1,1,1]);
});
test("wrong scope/digest and invalid limit never query database",async()=>{
  const f=fixture();
  await assert.rejects(f.p.authority.current({...scope,releaseId:"other"},f.o.digest));
  await assert.rejects(f.p.reviews.read(scope,"r1","a".repeat(64),1));
  await assert.rejects(f.p.reviews.read(scope,"r1",f.o.digest,2002));
  await assert.rejects(f.p.inventory.read(scope,"i1",{members:1,revenue:20001,costs:20001}));
  assert.equal(f.calls.length,0);
});
test("permission denial and replica never read protected SQL",async()=>{
  const f=fixture();f.setPermission(false);
  await assert.rejects(f.p.authority.current(scope,f.o.digest));
  assert.equal(f.calls.length,0);
  f.setPermission(true);f.setPrimary(false);
  await assert.rejects(f.p.authority.current(scope,f.o.digest));
  assert.equal(f.calls.some(c=>c.sql.includes("comparison_pin")),false);
});
test("authorization revoked after read discards the result",async()=>{
  const f=fixture();let calls=0;
  const p=createLtvComparisonPg(f.db,scope,f.o.digest,{allowed:async()=>++calls===1});
  await assert.rejects(p.authority.current(scope,f.o.digest));
  assert.equal(calls,2);
});
test("missing selection has no fallback; invalid source response fails closed",async()=>{
  const f=fixture();f.setCurrent(null);
  assert.equal(await f.p.authority.current(scope,f.o.digest),null);
  f.setReviews(null);
  await assert.rejects(f.p.reviews.read(scope,"r1",f.o.digest,1));
  f.setReviews([{}]);
  await assert.rejects(f.p.reviews.read(scope,"r1",f.o.digest,1));
});
