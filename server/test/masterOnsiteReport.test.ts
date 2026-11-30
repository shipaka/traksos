import test from 'node:test';
import assert from 'node:assert/strict';
import {parseOnsiteCommand,resolveOnsiteAnchor,decideOnsiteAppend,type OnsiteInterval} from '../src/services/masterOnsiteReport.ts';
import {registerMasterOnsiteReportRoutes} from '../src/http/masterOnsiteReportRoutes.ts';
import {Router} from '../src/http/router.ts';
import type {Db} from '../src/db/index.ts';
const base=Date.UTC(2026,10,30);
const t=(n:number)=>base+n*60000;
const id='7';
const actor='master';
const cmd={requestId:'00000000-0000-4000-8000-000000000001',assignmentEventId:id,
  phase:'diagnosis' as const,startMs:t(20),endMs:t(30)};
const anchor={id,arrivalMs:t(10)};
const bounds={anchor,status:'working',nowMs:t(60)};
const row:OnsiteInterval={...cmd,id:'101'};
const event=(id:string,type:string,atMs:number,actorId:string|null,assignedId:string|null=null)=>
  ({id,type,atMs,actorId,assignedId});
test('strict input accepts three closed analytical phases only',()=>{
  for(const phase of ['diagnosis','repair','waiting_parts'])
    assert.equal(parseOnsiteCommand({...cmd,phase}).phase,phase);
  for(const raw of [{...cmd,performerId:'other'},{...cmd,phase:'road'},{...cmd,endMs:cmd.startMs},
    {...cmd,endMs:t(1500)},{...cmd,startMs:NaN},{...cmd,assignmentEventId:'-1'}])
    assert.throws(()=>parseOnsiteCommand(raw));
});
test('anchor uses latest assignment including customer-selected offer and arrival actor',()=>{
  const order={status:'working',acceptedMs:t(2),arrivalMs:t(10)};
  const events=[event('1','accepted',t(0),'other','other'),event('2','performer_dropped',t(1),'other'),
    event(id,'offer_chosen',t(2),'customer',actor),event('8','arrive',t(11),actor)];
  assert.deepEqual(resolveOnsiteAnchor(actor,order,events),anchor);
  assert.equal(resolveOnsiteAnchor('other',order,events),null);
  assert.equal(resolveOnsiteAnchor(actor,order,events.slice(0,-1)),null);
  assert.equal(resolveOnsiteAnchor(actor,order,[...events,event('9','retry',t(12),'customer')]),null);
  assert.equal(resolveOnsiteAnchor(actor,order,[...events,event('9','arrive',t(12),actor)]),null);
});
test('same request replays even after completion, changed payload or attempt rejected',()=>{
  assert.equal(decideOnsiteAppend(cmd,[row],{...bounds,status:'completed'}),row);
  assert.throws(()=>decideOnsiteAppend({...cmd,phase:'repair'},[row],bounds));
  assert.throws(()=>decideOnsiteAppend(cmd,[row],{...bounds,anchor:{...anchor,id:'9'}}));
  assert.throws(()=>decideOnsiteAppend(cmd,[],{...bounds,status:'completed'}));
});
test('adjacent periods accepted; overlap, prearrival and future blocked',()=>{
  const newId='00000000-0000-4000-8000-000000000002';
  assert.equal(decideOnsiteAppend({...cmd,requestId:newId,phase:'waiting_parts',startMs:t(30),endMs:t(40)},[row],bounds),null);
  for(const times of [[25,40],[5,10],[50,70]])
    assert.throws(()=>decideOnsiteAppend({...cmd,requestId:newId,startMs:t(times[0]),endMs:t(times[1])},[row],bounds));
});
test('routes disabled by default, both restricted to master when explicitly mounted',()=>{
  const r=new Router(),path='/api/performer/orders/abc/onsite-reports';
  registerMasterOnsiteReportRoutes(r,{} as Db);
  assert.equal(r.match('GET',path),null);
  assert.equal(r.match('POST',path),null);
  registerMasterOnsiteReportRoutes(r,{} as Db,true);
  for(const method of ['GET','POST'])assert.deepEqual(r.match(method,path)?.route.auth,['master']);
});
