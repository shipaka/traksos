import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import type {Db,Queryable} from '../src/db/index.ts';
import {readMiniReportAnnotationHistory,type MiniHistoryOptions} from '../src/services/miniReportAnnotationHistory.ts';

const id=(n:number)=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const principal={actorId:id(1),reportOwnerId:id(1)},body={reportId:id(2)};
const payload='{"kind":"OFFLINE_IMPORT"}';
const digest=createHash('sha256').update('mini-report-pg-jsonb-v1\0').update(payload).digest('hex');
const binding={reportOwnerId:id(1),reportId:id(2),organizationId:id(3),
  scope:{kind:'truck',id:id(4)},authorityEpoch:'epoch-7',reportDigest:digest};
const {reportDigest:_digest,...grantBinding}=binding;
const grant={...grantBinding,actorId:id(1),permission:'history'};
const event=(n:number,patch:Record<string,unknown>={})=>({...binding,actorId:id(1),
  operationId:id(n),comment:'note '+n,photoIds:[],observedAt:100,acceptedAt:200,...patch});
const row=(e:ReturnType<typeof event>)=>({operation_id:e.operationId,event:e});
function setup(){
  const state={events:[row(event(10))] as {operation_id:string;event:unknown}[],
    report:{owner_id:id(1),id:id(2),payload_text:payload,garage_vehicle_id:id(4),
      garage_trailer_id:null,diagnostic_order_id:null},
    photos:new Map<string,unknown>(),calls:[] as string[],grants:[grant] as unknown[]};
  const q={async one(sql:string,params:unknown[]=[]){
    if(sql.includes('from mini_private_reports')){state.calls.push('report');return state.report;}
    if(sql.includes('clock_timestamp')){state.calls.push('clock');return {ms:'1000'};}
    if(sql.includes('from mini_report_protected_photos')){
      assert.doesNotMatch(sql,/ciphertext|\biv\b|\btag\b/);
      state.calls.push('photo:'+params[2]);return state.photos.get(String(params[2]))??null;
    }
    throw new Error('unexpected query');
  },async query(sql:string){assert.match(sql,/limit 501/);state.calls.push('events');return state.events;}} as unknown as Queryable;
  const db={driver:'pg',async tx<T>(fn:(q:Queryable)=>Promise<T>){return fn(q);}} as Db;
  const options:MiniHistoryOptions={enabled:true,sandboxInstance:false,
    async lockedHistoryAuthority(){state.calls.push('authority');return state.grants.length>1?state.grants.shift():state.grants[0];}};
  return {state,options,db,run:(p:unknown=principal,b:unknown=body)=>readMiniReportAnnotationHistory(db,options,p,b)};
}
function photo(n:number,revoked=false,patch:Record<string,unknown>={}){
  return {id:id(n),metadata:{...binding,id:id(n),uploadedBy:id(1),mediaType:'image/png',
    sizeBytes:1200,contentDigest:'a'.repeat(64),keyVersion:'key-1',processorRevision:'v1',...patch},
    state:revoked?'revoked':'protected_verified',revoked_at:revoked?new Date():null,
    revoked_by:revoked?id(1):null};
}
test('minimal history projection and final grant check',async()=>{
  const h=setup();assert.deepEqual(await h.run(),{kind:'history',reportId:id(2),items:[
    {operationId:id(10),comment:'note 10',observedAt:100,acceptedAt:200,photos:[]}]});
  assert.deepEqual(h.state.calls,['authority','report','events','clock','authority']);
});
test('orders by server acceptance time and UUID; no old epoch/actor/org disclosure',async()=>{
  const h=setup();h.state.events=[row(event(12)),row(event(11)),row(event(13,{acceptedAt:150})),
    row(event(14,{authorityEpoch:'old'})),row(event(15,{actorId:id(9)})),
    row(event(16,{organizationId:id(9)}))];
  const r=await h.run();assert.equal(r.kind,'history');
  if(r.kind==='history')assert.deepEqual(r.items.map(i=>i.operationId),[id(13),id(11),id(12)]);
});
test('photo states preserve reference order without bytes or key metadata',async()=>{
  const h=setup();h.state.events=[row(event(10,{photoIds:[id(22),id(21),id(23),id(24)]})),
    row(event(11,{photoIds:[id(21)]}))];
  h.state.photos.set(id(21),photo(21));h.state.photos.set(id(22),photo(22,true));
  h.state.photos.set(id(24),photo(24,false,{authorityEpoch:'old'}));
  const r=await h.run();assert.equal(r.kind,'history');
  if(r.kind==='history')assert.deepEqual(r.items[0].photos,[
    {photoId:id(22),status:'revoked'},{photoId:id(21),status:'recorded'},
    {photoId:id(23),status:'unavailable'},{photoId:id(24),status:'unavailable'}]);
  assert.equal(h.state.calls.filter(v=>v==='photo:'+id(21)).length,1);
});
test('missing permission, append-only permission and final denial fail closed',async()=>{
  for(const g of [null,{...grant,permission:'read'},{...grant,canAnnotate:true}]){
    const h=setup();h.state.grants=[g];assert.deepEqual(await h.run(),{kind:'unavailable'});
    assert.deepEqual(h.state.calls,['authority']);
  }
  const h=setup();h.state.grants=[grant,{...grant,authorityEpoch:'new'}];
  assert.deepEqual(await h.run(),{kind:'unavailable'});
});
test('corrupt/duplicate/oversized history never returns partial data',async()=>{
  for(const rows of [[row(event(10)),row(event(10))],
    [row(event(10,{reportDigest:'b'.repeat(64)}))],
    [row(event(10,{acceptedAt:1001}))],
    [{...row(event(10)),operation_id:id(99)}],
    Array.from({length:501},(_,n)=>row(event(n+100)))]){
    const h=setup();h.state.events=rows;assert.deepEqual(await h.run(),{kind:'unavailable'});
  }
});
test('overbound photo references deny before photo queries',async()=>{
  const h=setup();h.state.events=Array.from({length:3},(_,n)=>row(event(n+10,{
    photoIds:Array.from({length:5},(_,i)=>id(100+n*5+i))})));
  assert.deepEqual(await h.run(),{kind:'unavailable'});
  assert.ok(!h.state.calls.some(v=>v.startsWith('photo:')));
});
test('disabled, sandbox, malformed/cross-owner and non-PG avoid storage',async()=>{
  const h=setup();h.options.enabled=false;assert.deepEqual(await h.run(),{kind:'unavailable'});
  h.options.enabled=true;h.options.sandboxInstance=true;assert.deepEqual(await h.run(),{kind:'unavailable'});
  h.options.sandboxInstance=false;
  assert.deepEqual(await h.run({...principal,actorId:id(9)}),{kind:'unavailable'});
  assert.deepEqual(await h.run(principal,{...body,ownerId:id(9)}),{kind:'unavailable'});
  h.db.driver='mini';assert.deepEqual(await h.run(),{kind:'unavailable'});
  assert.deepEqual(h.state.calls,[]);
});
