import {test} from "node:test";
import assert from "node:assert/strict";
import type {Db,Queryable} from "../src/db/index.ts";
import {LtvStaffPilotBudget} from "../src/services/ltvStaffPilotBudget.ts";
import {ltvStaffPilotReady,LTV_STAFF_PILOT_DB} from "../src/services/ltvStaffPilotReadiness.ts";
const run="a".repeat(32),actor="00000000-0000-0000-0000-000000000001";
function fixture({identity=true,marker=true,global=0,used=0,drift=false}={}){
 const calls:{sql:string;args?:unknown[]}[]=[];
 let writes=0;
 const q={
  async query(sql:string,args?:unknown[]){
   calls.push({sql,args});
   if(sql.includes("current_database"))return [{ok:identity}];
   if(sql.includes("bool_and"))return [{ok:marker}];
   if(sql.startsWith("insert into")){writes++;return [{used:used+1}];}
   if(sql.startsWith("update ")){writes++;return [{used:drift?global:global+1}];}
   return [];
  },
  async one(sql:string,args?:unknown[]){
   calls.push({sql,args});return sql.includes("global_used")?(marker?{used:global}:null):(used?{used}:null);
  }
 } as unknown as Queryable;
 const db={driver:"pg",tx:async<T>(fn:(q:Queryable)=>Promise<T>)=>fn(q)} as Db;
 return {db,calls,writes:()=>writes};
}
test("readiness requires exact dedicated DB and explicit current marker",async()=>{
 const f=fixture();assert.equal(await ltvStaffPilotReady(f.db,run),true);
 assert.deepEqual(f.calls.find(c=>c.sql.includes("current_database"))?.args,[LTV_STAFF_PILOT_DB]);
 assert.deepEqual(f.calls.find(c=>c.sql.includes("bool_and"))?.args,[run]);
 assert.equal(await ltvStaffPilotReady(f.db,"invalid"),false);
 assert.equal(await ltvStaffPilotReady(fixture({marker:false}).db,run),false);
 const wrong=fixture({identity:false});assert.equal(await ltvStaffPilotReady(wrong.db,run),false);
 assert.equal(wrong.calls.some(c=>c.sql.includes("bool_and")),false);
});
test("budget locks the marker before both charges",async()=>{
 const f=fixture({global:4,used:2});assert.equal(await new LtvStaffPilotBudget(f.db,run).reserve(actor),true);
 assert.equal(f.writes(),2);
 const lock=f.calls.findIndex(c=>c.sql.includes("for update")),charge=f.calls.findIndex(c=>c.sql.startsWith("insert into"));
 assert.ok(lock>=0&&charge>lock);
 assert.deepEqual(f.calls[charge].args,[run,actor]);
});
test("actor and global lifetime limits deny without writes",async()=>{
 for(const opts of [{global:80},{used:30},{identity:false},{marker:false}]){
  const f=fixture(opts);assert.equal(await new LtvStaffPilotBudget(f.db,run).reserve(actor),false);
  assert.equal(f.writes(),0);
 }
});
test("inconsistent charge fails closed rather than returning admitted",async()=>{
 const f=fixture({drift:true});
 assert.equal(await new LtvStaffPilotBudget(f.db,run).reserve(actor),false);
 // Mock does not simulate rollback; real fixture must prove transaction atomicity.
});
test("invalid actor or run never starts query",async()=>{
 const f=fixture();assert.equal(await new LtvStaffPilotBudget(f.db,run).reserve("bad"),false);
 assert.equal(await new LtvStaffPilotBudget(f.db,"bad").reserve(actor),false);
 assert.deepEqual(f.calls,[]);
});
