import {test} from "node:test";
import assert from "node:assert/strict";
import type {Db} from "../src/db/index.ts";
import type {AuthUser} from "../src/http/router.ts";
import {createLtvLiveAuthority,type LtvFinancialPermissionSource} from "../src/services/ltvLiveAuthority.ts";
const actorId="00000000-0000-0000-0000-000000000001";
const bearerHash="a".repeat(64);
const user:AuthUser={id:actorId,phone:"+70000000000",name:null,roles:["admin"],status:"active",owner_id:null};
const row={actorId,status:"active",roles:["admin"],ownerId:null,previewUntil:null};
function fixture(){
  let current:AuthUser|null=user;
  let stored:unknown=row;
  let enabled=true,production=true,sandbox=false;
  let allow=true,epoch="e1",wrongSession=false;
  const calls:string[]=[];
  const q={async query(sql:string){calls.push(sql);return [];},
    async one(sql:string,args:unknown[]){calls.push(sql);assert.deepEqual(args,[bearerHash,actorId]);return stored;}};
  const db={driver:"pg",async tx(fn:(q:unknown)=>unknown){return fn(q);}} as unknown as Db;
  const permission:LtvFinancialPermissionSource={async current(_q,input){
    calls.push("permission");return allow?{...input,sessionId:wrongSession?"other":input.sessionId,
      scopeId:"scope",authorityEpoch:epoch,permission:"financial_analytics_ltv"}:null;
  }};
  const auth={async authenticateRealtimeSession(hash:string){assert.equal(hash,bearerHash);calls.push("auth");return current;}};
  const read=createLtvLiveAuthority(db,auth,permission,()=>({enabled,production,sandbox}));
  return {read,calls,setUser:(x:AuthUser|null)=>{current=x;},setRow:(x:unknown)=>{stored=x;},
    disable:()=>{enabled=false;},demo:()=>{sandbox=true;},dev:()=>{production=false;},
    revoke:()=>{allow=false;},changeEpoch:()=>{epoch="e2";},wrongSession:()=>{wrongSession=true;}};
}
test("canonical live session and exact independent financial grant required",async()=>{
  const f=fixture();const r=await f.read(actorId,bearerHash);
  assert.ok(r);assert.equal(r.actorId,actorId);assert.equal(r.permission,"financial_analytics_ltv");
  assert.notEqual(r.sessionId,bearerHash);assert.match(r.sessionId,/^[0-9a-f]{64}$/);
  assert.equal(f.calls.filter(x=>x==="auth").length,2);
  assert.match(f.calls[1],/repeatable read read only/);
  assert.match(f.calls[2],/expires_at>clock_timestamp/);
  assert.match(f.calls[2],/admin_preview_until is null/);
});
test("disabled, development and sandbox do not query sources",async()=>{
  for(const stop of ["disable","demo","dev"] as const){
    const f=fixture();f[stop]();assert.equal(await f.read(actorId,bearerHash),null);
    assert.deepEqual(f.calls,[]);
  }
});
test("wrong actor, expired session, non-admin and mixed moderator denied",async()=>{
  for(const u of [null,{...user,id:"other"},{...user,roles:["client"]},
    {...user,roles:["admin","moderator"]},{...user,status:"blocked"},{...user,owner_id:"other"}]){
    const f=fixture();f.setUser(u);assert.equal(await f.read(actorId,bearerHash),null);
    assert.deepEqual(f.calls,["auth"]);
  }
});
test("missing DB session and temporary preview cannot obtain permission",async()=>{
  for(const value of [null,{...row,previewUntil:"2027-01-01"},{...row,ownerId:"other"}]){
    const f=fixture();f.setRow(value);assert.equal(await f.read(actorId,bearerHash),null);
    assert.equal(f.calls.includes("permission"),false);
  }
});
test("admin role alone is insufficient and permission must bind exact session",async()=>{
  const f=fixture();f.revoke();assert.equal(await f.read(actorId,bearerHash),null);
  const g=fixture();g.wrongSession();assert.equal(await g.read(actorId,bearerHash),null);
});
test("epoch rotation changes live authority while preserving session identity",async()=>{
  const f=fixture();const first=await f.read(actorId,bearerHash);f.changeEpoch();
  const next=await f.read(actorId,bearerHash);assert.ok(first&&next);
  assert.equal(first.sessionId,next.sessionId);assert.notEqual(first.authorityEpoch,next.authorityEpoch);
});
test("canonical recheck denies revocation after database permission read",async()=>{
  let reads=0;
  const db={driver:"pg",async tx(fn:(q:unknown)=>unknown){return fn({
    async query(){return [];},async one(){return row;}
  });}} as unknown as Db;
  const read=createLtvLiveAuthority(db,{async authenticateRealtimeSession(){return ++reads===1?user:null;}},
    {async current(_q,input){return {...input,scopeId:"scope",authorityEpoch:"epoch",permission:"financial_analytics_ltv"};}},
    ()=>({enabled:true,production:true,sandbox:false}));
  assert.equal(await read(actorId,bearerHash),null);
});
