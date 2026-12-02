import {test} from "node:test";
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import type {Db,Queryable} from "../src/db/index.ts";
import type {AuthUser} from "../src/http/router.ts";
import {createLtvStaffAuthority} from "../src/services/ltvStaffAuthority.ts";

const actor="00000000-0000-0000-0000-000000000001";
const assignment="00000000-0000-0000-0000-000000000002";
const other="00000000-0000-0000-0000-000000000003";
const bearer="a".repeat(64),session=createHash("sha256").update("ltv-session-v1:"+bearer).digest("hex");
const ownerPhone="+79000000001",employeePhone="+79000000002";
const user:AuthUser={id:actor,phone:employeePhone,name:null,status:"active",roles:["client"],owner_id:null};
const row={actorId:actor,assignmentId:assignment,sessionId:session,revision:"1",scopeId:"scope"};
function fixture(){
 let current:AuthUser|null=user,record:unknown=row,ready=true;
 let checks=0,auths=0,transactions=0;
 const calls:{sql:string;params?:unknown[]}[]=[];
 const q={async query(sql:string){calls.push({sql});return [];},
   async one(sql:string,params:unknown[]){calls.push({sql,params});return record;}} as unknown as Queryable;
 const db={driver:"pg",tx:async<T>(fn:(q:Queryable)=>Promise<T>)=>{transactions++;return fn(q);}} as Db;
 const auth={async authenticateRealtimeSession(h:string){assert.equal(h,bearer);auths++;return current;}};
 const read=createLtvStaffAuthority(db,auth,{ownerPhone,excludedPhones:["+79000000005"]},async()=>{checks++;return ready;});
 return {read,db,auth,calls,counts:()=>[checks,auths,transactions],setUser:(v:AuthUser|null)=>{current=v;},
   setRow:(v:unknown)=>{record=v;},disable:()=>{ready=false;}};
}
test("exact canonical assignment, same-stream grant and current personal session",async()=>{
 const f=fixture();assert.deepEqual(await f.read(actor,bearer,assignment),{
   actorId:actor,sessionId:session,scopeId:"scope",authorityEpoch:"staff:"+assignment+":1",permission:"financial_analytics_ltv"});
 assert.deepEqual(f.counts(),[2,2,1]);
 assert.deepEqual(f.calls[2].params,[actor,bearer,assignment,session,ownerPhone,["+79000000005"]]);
 assert.match(f.calls[2].sql,/order by revision desc limit 1/);
 assert.match(f.calls[2].sql,/financial_staff_grant_bindings/);
 assert.match(f.calls[2].sql,/a\.staff_role='analyst'/);
 assert.match(f.calls[2].sql,/a\.ended_at is null/);
 assert.match(f.calls[2].sql,/a\.accepted_at<=g\.recorded_at/);
 assert.match(f.calls[2].sql,/s\.expires_at>clock_timestamp/);
});
test("disabled release and invalid identifiers never touch financial data",async()=>{
 const f=fixture();f.disable();assert.equal(await f.read(actor,bearer,assignment),null);
 assert.deepEqual(f.counts(),[1,0,0]);
 const g=fixture();assert.equal(await g.read(actor,"invalid",assignment),null);
 assert.equal(await g.read(actor,bearer,"../admin"),null);
 assert.deepEqual(g.counts(),[0,0,0]);
});
test("ordinary administrator, moderator, wrong user and blocked accounts are not staff",async()=>{
 for(const patch of [null,{roles:["admin"]},{roles:["client","moderator"]},{id:other},
   {owner_id:other},{status:"blocked"},{phone:ownerPhone},{phone:"+79000000005"}]){
   const f=fixture();f.setUser(patch===null?null:{...user,...patch});
   assert.equal(await f.read(actor,bearer,assignment),null);assert.equal(f.counts()[2],0);
 }
});
test("unbound, revoked, reassigned and stale session rows cannot reuse financial grants",async()=>{
 for(const v of [null,{...row,assignmentId:other},{...row,actorId:other},{...row,sessionId:"b".repeat(64)},
   {...row,scopeId:""},{...row,revision:"0"},{...row,revision:"9223372036854775808"}]){
   const f=fixture();f.setRow(v);assert.equal(await f.read(actor,bearer,assignment),null);
 }
});
test("revision and assignment are bound into irreversible authority generation",async()=>{
 const f=fixture();const first=await f.read(actor,bearer,assignment);
 f.setRow({...row,revision:"9007199254740993"});const second=await f.read(actor,bearer,assignment);
 assert.ok(first&&second);assert.notEqual(first.authorityEpoch,second.authorityEpoch);
 assert.equal(second.authorityEpoch,"staff:"+assignment+":9007199254740993");
 f.setRow({...row,assignmentId:other,revision:"9007199254740994"});
 assert.equal(await f.read(actor,bearer,assignment),null);
 const third=await f.read(actor,bearer,other);assert.ok(third);
 assert.notEqual(third.authorityEpoch,second.authorityEpoch);
});
test("canonical session and independent approval must still be valid at return",async()=>{
 const f=fixture();let calls=0;
 const auth={async authenticateRealtimeSession(){return ++calls===1?user:null;}};
 const first=createLtvStaffAuthority(f.db,auth,{ownerPhone,excludedPhones:[]},async()=>true);
 assert.equal(await first(actor,bearer,assignment),null);
 let checks=0;
 const second=createLtvStaffAuthority(f.db,f.auth,{ownerPhone,excludedPhones:[]},async()=>++checks===1);
 assert.equal(await second(actor,bearer,assignment),null);
});
test("database failure is denied without permissive fallback",async()=>{
 const f=fixture();
 const read=createLtvStaffAuthority({...f.db,tx:async()=>{throw Error("private error");}},f.auth,
   {ownerPhone,excludedPhones:[]},async()=>true);
 assert.equal(await read(actor,bearer,assignment),null);
});
