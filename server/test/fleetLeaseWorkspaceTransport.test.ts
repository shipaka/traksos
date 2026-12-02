import {test} from 'node:test';
import assert from 'node:assert/strict';
import {decodeLeaseWorkspaceProof,discoverLeaseWorkspace,readLeaseWorkspaceCalendar,type LeaseWorkspaceTransport} from '../../web/src/screens/fleetLeaseWorkspaceTransport.ts';
import type {LeaseCalendarContext} from '../../web/src/screens/fleetLeaseCalendarView.ts';

const actorId='10000000-0000-4000-8000-000000000001';
const payload={capability:'fleet_lease_calendar_owner',actorId,sessionEpoch:'a'.repeat(64),scopeEpoch:'b'.repeat(64),
  today:'2026-12-01',validForMs:3000};
const context:LeaseCalendarContext={capability:'fleet_lease_calendar_owner',actorId,
  sessionEpoch:payload.sessionEpoch,scopeEpoch:payload.scopeEpoch,generation:2,from:'2026-12-01',to:'2026-12-31'};
function fixture(){
  let current=true,now=1000,body:unknown=payload;
  const calls:{url:string;options:RequestInit}[]=[];
  const d:LeaseWorkspaceTransport={origin:'https://test.example',apiBase:'',token:'test-bearer',now:()=>now,current:()=>current,
    fetch:async(url,options)=>{calls.push({url,options});return new Response(JSON.stringify(body),{headers:{'content-type':'application/json'}});}};
  return {d,calls,set:(v:unknown)=>{body=v;},deny:()=>{current=false;},advance:(n:number)=>{now+=n;}};
}
test('proof exact DTO, conservative expiry and real civil date',()=>{
  const proof=decodeLeaseWorkspaceProof(payload,actorId,1,1000,1100);
  assert.equal(proof?.expiresAt,4000);
  for(const patch of [{today:'2026-02-30'},{actorId:'other'},{validForMs:30001},{organizationId:'private'}])
    assert.equal(decodeLeaseWorkspaceProof({...payload,...patch},actorId,1,1000,1100),null);
  assert.equal(decodeLeaseWorkspaceProof(payload,actorId,1,1000,4000),null);
});
test('discovery and bound calendar send exact fixed no-store HTTPS requests',async()=>{
  const f=fixture();assert.ok(await discoverLeaseWorkspace(f.d,actorId,2));
  f.set({status:'complete',items:[],unknown:0,truncated:false});
  assert.deepEqual(await readLeaseWorkspaceCalendar(f.d,context),{status:'complete',items:[],unknown:0,truncated:false});
  assert.equal(f.calls[0].url,'https://test.example/api/fleet/lease-calendar-capability');
  assert.equal(f.calls[1].url,'https://test.example/api/fleet/lease-calendar?from=2026-12-01&to=2026-12-31');
  assert.equal((f.calls[1].options.headers as Record<string,string>)['x-traksos-lease-binding'],payload.sessionEpoch+'.'+payload.scopeEpoch);
  for(const c of f.calls){assert.equal(c.options.redirect,'error');assert.equal(c.options.cache,'no-store');assert.equal(c.options.credentials,'omit');}
});
test('insecure, cross-origin or already retired transport never sends a bearer',async()=>{
  for(const patch of [{origin:'http://test.example'},{apiBase:'https://other.example'},{apiBase:'https://test.example/path'}]){
    const f=fixture();assert.equal(await discoverLeaseWorkspace({...f.d,...patch},actorId,1),null);assert.equal(f.calls.length,0);
  }
  const f=fixture();f.deny();assert.equal(await discoverLeaseWorkspace(f.d,actorId,1),null);assert.equal(f.calls.length,0);
});
test('oversized response, bad type and invalid calendar range fail closed',async()=>{
  const f=fixture();f.set('x'.repeat(5000));assert.equal(await discoverLeaseWorkspace(f.d,actorId,1),null);
  await assert.rejects(readLeaseWorkspaceCalendar(f.d,{...context,to:'2027-03-01'}));
  const g=fixture();g.d.fetch=async()=>new Response(JSON.stringify(payload),{headers:{'content-type':'text/html'}});
  assert.equal(await discoverLeaseWorkspace(g.d,actorId,1),null);
});
test('late response on retired bearer is discarded',async()=>{
  const f=fixture();f.d.fetch=async()=>{f.deny();return new Response(JSON.stringify(payload),{headers:{'content-type':'application/json'}});};
  assert.equal(await discoverLeaseWorkspace(f.d,actorId,1),null);
});
