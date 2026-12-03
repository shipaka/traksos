import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import type {Db,Queryable} from '../src/db/index.ts';
import {sealMiniReportPhoto} from '../src/services/miniReportProtectedPhoto.ts';
import {readMiniReportPhoto,revokeMiniReportPhoto,type MiniPhotoAccessOptions} from '../src/services/miniReportPhotoAccess.ts';

const id=(n:number)=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const principal={actorId:id(1),reportOwnerId:id(1)};
const body={reportId:id(2),photoId:id(3)};
const payload='{"kind":"OFFLINE_IMPORT"}';
const grant={...principal,reportId:id(2),organizationId:id(4),
  scope:{kind:'truck',id:id(5)},authorityEpoch:'epoch-7'};
const bytes=Buffer.alloc(1200);Buffer.from('89504e470d0a1a0a','hex').copy(bytes);
const keys=(v:string)=>v==='key-1'?Buffer.alloc(32,7):null;
function setup(){
  const env=sealMiniReportPhoto({id:id(3),reportOwnerId:id(1),reportId:id(2),
    organizationId:id(4),uploadedBy:id(1),scope:grant.scope,authorityEpoch:grant.authorityEpoch,
    reportDigest:createHash('sha256').update('mini-report-pg-jsonb-v1\0').update(payload).digest('hex'),
    mediaType:'image/png'},bytes,{contentDigest:createHash('sha256').update(bytes).digest('hex'),
    mediaType:'image/png',processorRevision:'v1',reencoded:true,metadataStripped:true,malwareCleared:true},'key-1',keys);
  assert.ok(env);
  const state={photo:{...env,state:'protected_verified',revoked_at:null as unknown,revoked_by:null as string|null},
    report:{owner_id:id(1),id:id(2),payload_text:payload,garage_vehicle_id:id(5),
      garage_trailer_id:null,diagnostic_order_id:null},
    calls:[] as string[],allowed:true,finalAllowed:true,authCalls:0,updates:0,confirmed:true,commitFails:false};
  const q={async one(sql:string){
    if(sql.includes('from mini_private_reports')){state.calls.push('report');return state.report;}
    if(sql.includes('from mini_report_protected_photos')){state.calls.push('photo');return state.photo;}
    if(sql.includes('update mini_report_protected_photos')){
      state.calls.push('update');state.updates++;state.photo.state='revoked';
      state.photo.revoked_at=new Date();state.photo.revoked_by=id(1);
      return state.confirmed?{id:id(3)}:null;
    }
    throw new Error('unexpected query');
  }} as unknown as Queryable;
  const db={driver:'pg',async tx<T>(fn:(q:Queryable)=>Promise<T>){
    const before={...state.photo};
    try{const r=await fn(q);if(state.commitFails)throw new Error('commit failed');return r;}
    catch(e){state.photo=before;throw e;}
  }} as Db;
  const options:MiniPhotoAccessOptions={enabled:true,sandboxInstance:false,keys,
    async lockedPhotoAuthority(_q,_t,action){
      state.calls.push(action);state.authCalls++;
      return state.allowed&&(state.authCalls%2===1||state.finalAllowed)?{...grant,permission:action}:null;
    }};
  return {state,options,db,read:(p:unknown=principal,b:unknown=body)=>readMiniReportPhoto(db,options,p,b),
    revoke:()=>revokeMiniReportPhoto(db,options,principal,body)};
}
test('authorized read rechecks independent permission before returning bytes',async()=>{
  const h=setup(),r=await h.read();assert.equal(r.kind,'file');
  if(r.kind==='file'){assert.equal(r.mediaType,'image/png');assert.deepEqual(r.bytes,bytes);}
  assert.deepEqual(h.state.calls,['read','report','photo','read']);assert.equal(h.state.updates,0);
});
test('annotation grants, other principals, malformed body and disabled access deny',async()=>{
  const h=setup();h.options.lockedPhotoAuthority=async()=>({...grant,canAnnotate:true});
  assert.deepEqual(await h.read(),{kind:'unavailable'});
  const g=setup();assert.deepEqual(await g.read({...principal,actorId:id(9)}),{kind:'unavailable'});
  assert.deepEqual(await g.read(principal,{...body,ownerId:id(9)}),{kind:'unavailable'});
  g.options.enabled=false;assert.deepEqual(await g.read(),{kind:'unavailable'});
  assert.deepEqual(g.state.calls,[]);
});
test('lost current authority or incorrect scope rejects without disclosure',async()=>{
  const h=setup();h.state.finalAllowed=false;
  assert.deepEqual(await h.read(),{kind:'unavailable'});
  const g=setup();g.state.report.garage_vehicle_id=id(9);
  assert.deepEqual(await g.read(),{kind:'unavailable'});
});
test('tampering or missing key denies reads and ordinary revocation',async()=>{
  const h=setup();h.state.photo.tag=Buffer.alloc(16);
  assert.deepEqual(await h.read(),{kind:'unavailable'});
  assert.deepEqual(await h.revoke(),{kind:'unavailable'});assert.equal(h.state.updates,0);
});
test('revocation is one-way, idempotent and leaves report and ciphertext intact',async()=>{
  const h=setup(),before=Buffer.from(h.state.photo.ciphertext);
  assert.deepEqual(await h.revoke(),{kind:'revoked',photoId:id(3)});
  assert.equal(h.state.photo.state,'revoked');assert.equal(h.state.photo.revoked_by,id(1));
  assert.deepEqual(await h.read(),{kind:'unavailable'});
  assert.deepEqual(await h.revoke(),{kind:'revoked',photoId:id(3)});
  assert.equal(h.state.updates,1);assert.deepEqual(h.state.photo.ciphertext,before);
  assert.equal(h.state.report.payload_text,payload);
});
test('read permission cannot authorize revocation; final denial does not mutate',async()=>{
  const h=setup();h.options.lockedPhotoAuthority=async()=>({...grant,permission:'read'});
  assert.deepEqual(await h.revoke(),{kind:'unavailable'});
  const g=setup();g.state.finalAllowed=false;
  assert.deepEqual(await g.revoke(),{kind:'unavailable'});assert.equal(g.state.updates,0);
});
test('unconfirmed revoke and failed commit throw, modeled rollback keeps state',async()=>{
  const h=setup();h.state.confirmed=false;
  await assert.rejects(h.revoke(),/mini_photo_revoke_unconfirmed/);
  assert.equal(h.state.photo.state,'protected_verified');
  const g=setup();g.state.commitFails=true;
  await assert.rejects(g.read(),/commit failed/);
  await assert.rejects(g.revoke(),/commit failed/);
  assert.equal(g.state.photo.state,'protected_verified');
});
