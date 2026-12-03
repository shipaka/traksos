import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import type {Db,Queryable} from '../src/db/index.ts';
import {ingestMiniReportPhoto,type MiniPhotoIngestOptions} from '../src/services/miniReportPhotoIngest.ts';

const id=(n:number)=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const principal={actorId:id(1),reportOwnerId:id(1)};
const body={reportId:id(2),photoId:id(3),mediaType:'image/png'};
const grant={...principal,reportId:id(2),organizationId:id(4),
  scope:{kind:'truck',id:id(5)},authorityEpoch:'epoch-7',canAnnotate:true};
const bytes=Buffer.alloc(1200);Buffer.from('89504e470d0a1a0a','hex').copy(bytes);
const evidenceFor=(b:Buffer)=>({contentDigest:createHash('sha256').update(b).digest('hex'),
  mediaType:'image/png',processorRevision:'v1',reencoded:true,metadataStripped:true,malwareCleared:true});
function setup(){
  const state={row:{owner_id:id(1),id:id(2),payload_text:'{"kind":"OFFLINE_IMPORT"}',
    garage_vehicle_id:id(5),garage_trailer_id:null,diagnostic_order_id:null},
    old:null as null|{metadata:unknown;iv:Buffer;tag:Buffer;ciphertext:Buffer;state:string},
    reportCount:0,ownerCount:0,grants:[grant] as unknown[],
    confirmed:true,writes:0,tx:0,calls:[] as string[]};
  const q={async one(sql:string,params:unknown[]=[]){
    if(sql.includes('from mini_private_reports')){state.calls.push('report');return state.row;}
    if(sql.includes('count(*)')){state.calls.push(params.length===2?'report-quota':'owner-quota');
      return {n:params.length===2?state.reportCount:state.ownerCount};}
    if(sql.includes('from mini_report_protected_photos')){state.calls.push('photo');return state.old;}
    if(sql.includes('insert into mini_report_protected_photos')){
      state.calls.push('insert');state.writes++;
      state.old={metadata:JSON.parse(String(params[3])),iv:params[4] as Buffer,
        tag:params[5] as Buffer,ciphertext:params[6] as Buffer,state:'protected_verified'};
      return state.confirmed?{id:params[2]}:null;
    }
    throw new Error('unexpected query');
  }} as unknown as Queryable;
  const db={driver:'pg',async tx<T>(fn:(q:Queryable)=>Promise<T>){
    state.tx++;const before=state.old;try{return await fn(q);}
    catch(e){state.old=before;throw e;}
  }} as Db;
  const options:MiniPhotoIngestOptions={enabled:true,sandboxInstance:false,keyVersion:'key-1',
    keys:v=>v==='key-1'?Buffer.alloc(32,7):null,
    async lockedAuthority(){state.calls.push('authority');return state.grants.length>1?state.grants.shift():state.grants[0];}};
  return {state,db,options,run:(request:unknown=body,b=bytes,e:unknown=evidenceFor(b))=>
    ingestMiniReportPhoto(db,options,principal,request,b,e)};
}
test('locks current authority and report, bounds quotas, confirms exact insert',async()=>{
  const h=setup();
  assert.deepEqual(await h.run(),{kind:'accepted',photoId:id(3)});
  assert.deepEqual(h.state.calls,['authority','report','photo','report-quota','owner-quota','authority','insert']);
  assert.ok(h.state.old);assert.notDeepEqual(h.state.old.ciphertext,bytes);
  assert.equal(bytes[0],137);
});
test('exact authenticated replay succeeds at quota without second write',async()=>{
  const h=setup();await h.run();h.state.reportCount=12;h.state.ownerCount=200;
  assert.deepEqual(await h.run(),{kind:'accepted',photoId:id(3)});
  assert.equal(h.state.writes,1);
});
test('changed bytes or authority epoch conflict; revoked or corrupted row unavailable',async()=>{
  const h=setup();await h.run();const changed=Buffer.from(bytes);changed[100]=1;
  assert.deepEqual(await h.run(body,changed),{kind:'conflict'});
  h.state.grants=[{...grant,authorityEpoch:'epoch-8'}];
  assert.deepEqual(await h.run(),{kind:'conflict'});
  h.state.grants=[grant];assert.ok(h.state.old);
  h.state.old.state='revoked';assert.deepEqual(await h.run(),{kind:'unavailable'});
  h.state.old.state='protected_verified';h.state.old.tag=Buffer.alloc(16);
  assert.deepEqual(await h.run(),{kind:'unavailable'});
});
test('either provisional quota independently prevents new upload',async()=>{
  for(const [report,owner] of [[12,12],[0,200]]){
    const h=setup();h.state.reportCount=report;h.state.ownerCount=owner;
    assert.deepEqual(await h.run(),{kind:'capacity'});assert.equal(h.state.writes,0);
  }
});
test('invalid count or lost authority fails closed',async()=>{
  const h=setup();h.state.reportCount=2;h.state.ownerCount=1;
  assert.deepEqual(await h.run(),{kind:'unavailable'});
  const g=setup();g.state.grants=[grant,null];
  assert.deepEqual(await g.run(),{kind:'unavailable'});assert.equal(g.state.writes,0);
});
test('untrusted processor evidence and wrong report association deny',async()=>{
  const h=setup();
  assert.deepEqual(await h.run(body,bytes,{...evidenceFor(bytes),metadataStripped:false}),{kind:'unavailable'});
  h.state.row.garage_vehicle_id=id(9);
  assert.deepEqual(await h.run(),{kind:'unavailable'});
});
test('feature disabled, invalid request and non-PG avoid transaction',async()=>{
  const h=setup();h.options.enabled=false;
  assert.deepEqual(await h.run(),{kind:'unavailable'});
  assert.deepEqual(await h.run({...body,ownerId:id(9)}),{kind:'invalid'});
  h.options.enabled=true;h.db.driver='mini';assert.deepEqual(await h.run(),{kind:'unavailable'});
  assert.equal(h.state.tx,0);
});
test('missing insert confirmation throws and modeled transaction rolls back',async()=>{
  const h=setup();h.state.confirmed=false;
  await assert.rejects(h.run(),/mini_photo_insert_unconfirmed/);
  assert.equal(h.state.old,null);
});
