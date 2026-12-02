import test from 'node:test';
import assert from 'node:assert/strict';
import {createAdminAuditGrantTransport,type AuditGrantTransportPorts} from '../../web/src/screens/adminAuditGrantTransport.ts';
const proof='g1.200.'+'a'.repeat(32)+'.'+'b'.repeat(64);
const grant={status:'available',fromMs:100,toMs:200,proof,ttlMs:15000};
const summary={status:'available',coverage:'mapped_actions_only',fromMs:100,toMs:200,counts:{
  role_change:{warning:1,critical:0},financial_adjustment:{warning:0,critical:0},sensitive_settings:{warning:0,critical:0}},unattributedEvents:0};
const hidden={status:'not_available'};
function fixture(){
  let now=10,session:string|null='session',bearer:string|null='synthetic-bearer';
  const calls:Array<{method:string;path:string;body:unknown}>=[];
  const p:AuditGrantTransportPorts={now:()=>now,sessionGeneration:()=>session,bearer:()=>bearer,
    request:async(method,path,body)=>{calls.push({method,path,body});return method==='GET'?grant:summary;}};
  return {p,t:createAdminAuditGrantTransport(p),calls,setNow:(n:number)=>{now=n;},setSession:(s:string|null)=>{session=s;},setBearer:(s:string|null)=>{bearer=s;}};
}
function deferred<T>(){let resolve!:(v:T)=>void;const promise=new Promise<T>(r=>{resolve=r;});return {promise,resolve};}
test('grant and summary are paired, proof never enters visible DTO',async()=>{
  const f=fixture(),a=new AbortController();
  const g=await f.t.acquire('session',a.signal);
  assert.deepEqual(g,{ownerCapability:'audit-local-1',sessionGeneration:'session',fromMs:100,toMs:200,verifiedAtMs:10,expiresAtMs:15010});
  assert.deepEqual(await f.t.read('session',a.signal),summary);
  assert.equal(f.calls[0].path,'/api/admin/ops/audit-signals/grant');
  assert.deepEqual(f.calls[1],{method:'POST',path:'/api/admin/ops/audit-signals/read',body:{proof}});
  assert.deepEqual(await f.t.read('session',a.signal),hidden);assert.equal(f.calls.length,2);
});
test('grant exact shape and window required',async()=>{
  for(const g of [{...grant,extra:'private'},{...grant,proof:'invalid'},{...grant,ttlMs:30000},{...grant,toMs:201},{...grant,fromMs:-1}]){
    const f=fixture(),a=new AbortController();f.p.request=async()=>g;
    assert.equal(await f.t.acquire('session',a.signal),null);assert.deepEqual(await f.t.read('session',a.signal),hidden);
  }
});
test('elapsed acquisition time consumes local TTL',async()=>{
  const f=fixture(),a=new AbortController(),d=deferred<unknown>();f.p.request=()=>d.promise;
  const pending=f.t.acquire('session',a.signal);f.setNow(15010);d.resolve(grant);
  assert.equal(await pending,null);assert.deepEqual(await f.t.read('session',a.signal),hidden);
});
test('bearer replacement without session marker change fails closed',async()=>{
  const f=fixture(),a=new AbortController();await f.t.acquire('session',a.signal);f.setBearer('new-bearer');
  assert.deepEqual(await f.t.read('session',a.signal),hidden);assert.equal(f.calls.length,1);
});
test('grant cannot be used by another signal and abort drops original grant',async()=>{
  const f=fixture(),a=new AbortController(),b=new AbortController();await f.t.acquire('session',a.signal);
  assert.deepEqual(await f.t.read('session',b.signal),hidden);a.abort();
  assert.deepEqual(await f.t.read('session',a.signal),hidden);assert.equal(f.calls.length,1);
});
test('stale acquisition cannot replace newer grant',async()=>{
  const f=fixture(),a=new AbortController(),b=new AbortController(),d=deferred<unknown>();let calls=0;
  f.p.request=async(method)=>method==='GET'?(++calls===1?d.promise:grant):summary;
  const old=f.t.acquire('session',a.signal);assert.ok(await f.t.acquire('session',b.signal));d.resolve(grant);
  assert.equal(await old,null);assert.deepEqual(await f.t.read('session',b.signal),summary);
});
test('late read after session change or abort is discarded',async()=>{
  for(const action of ['session','abort','expiry'] as const){
    const f=fixture(),a=new AbortController();await f.t.acquire('session',a.signal);
    const d=deferred<unknown>();f.p.request=()=>d.promise;const read=f.t.read('session',a.signal);
    if(action==='session')f.setSession('other');else if(action==='abort')a.abort();else f.setNow(15010);
    d.resolve(summary);assert.deepEqual(await read,hidden);
  }
});
test('transport failure consumes grant without retry; wrong window never displayed',async()=>{
  const f=fixture(),a=new AbortController();await f.t.acquire('session',a.signal);
  f.p.request=async()=>{throw new Error('private');};
  assert.deepEqual(await f.t.read('session',a.signal),hidden);assert.deepEqual(await f.t.read('session',a.signal),hidden);
  f.p.request=async(method)=>method==='GET'?grant:{...summary,fromMs:0};
  await f.t.acquire('session',a.signal);assert.deepEqual(await f.t.read('session',a.signal),hidden);
});
test('explicit clear and monotonic clock rollback drop grant',async()=>{
  const f=fixture(),a=new AbortController();await f.t.acquire('session',a.signal);f.t.clear();
  assert.deepEqual(await f.t.read('session',a.signal),hidden);
  await f.t.acquire('session',a.signal);f.setNow(9);
  assert.deepEqual(await f.t.read('session',a.signal),hidden);
});
