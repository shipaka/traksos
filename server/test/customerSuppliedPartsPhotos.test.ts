import assert from 'node:assert/strict';
import test from 'node:test';
import {createHash} from 'node:crypto';
import type {Queryable,Db} from '../src/db/index.ts';
import {sealCustomerPartsJpeg,openCustomerPartsJpeg,PgCustomerPartsPhotoEvidence,CustomerSuppliedPartsPhotos} from '../src/services/customerSuppliedPartsPhotos.ts';
import type {PartsProof} from '../src/services/customerSuppliedPartsStore.ts';
const id=(n:number)=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const bytes=Buffer.alloc(1024,17);
bytes.set([255,216,255],0);bytes.set([255,217],bytes.length-2);
// Synthetic envelope only: this is not a real JPEG or a sanitizer test.
const key=Buffer.alloc(32,3),sha256=createHash('sha256').update(bytes).digest('hex');
const scope={orderId:id(1),scopeEpoch:id(2),photoId:id(3),uploaderId:id(4),requestId:id(5),keyId:'test-v1',sha256,sizeBytes:bytes.length};
const actor={userId:id(4),sessionHash:'a'.repeat(64)};
const proof:PartsProof={actorId:actor.userId,binding:{orderId:scope.orderId,clientId:actor.userId,vehicleId:null},scopeEpoch:scope.scopeEpoch,
  role:'client',assignment:null,canReplace:true,canReview:false};
test('encrypted bytes roundtrip with random IV and authenticated scope',()=>{
  const a=sealCustomerPartsJpeg(scope,bytes,key),b=sealCustomerPartsJpeg(scope,bytes,key);
  assert.notDeepEqual(a.iv,b.iv);assert.notDeepEqual(a.ciphertext,bytes);
  assert.deepEqual(openCustomerPartsJpeg(scope,a,key),bytes);
  for(const field of ['orderId','scopeEpoch','photoId','uploaderId','requestId'] as const){
    assert.throws(()=>openCustomerPartsJpeg({...scope,[field]:id(99)},a,key));
  }
  assert.throws(()=>openCustomerPartsJpeg({...scope,keyId:'other'},a,key));
});
test('wrong key, corrupt tag/ciphertext, malformed size or digest rejected',()=>{
  const a=sealCustomerPartsJpeg(scope,bytes,key);
  const badTag=Buffer.from(a.tag);badTag[0]^=1;
  const badBody=Buffer.from(a.ciphertext);badBody[10]^=1;
  assert.throws(()=>openCustomerPartsJpeg(scope,a,Buffer.alloc(32,8)));
  assert.throws(()=>openCustomerPartsJpeg(scope,{...a,tag:badTag},key));
  assert.throws(()=>openCustomerPartsJpeg(scope,{...a,ciphertext:badBody},key));
  assert.throws(()=>sealCustomerPartsJpeg({...scope,sizeBytes:999},bytes,key));
  assert.throws(()=>sealCustomerPartsJpeg({...scope,sha256:'0'.repeat(64)},bytes,key));
});
test('photo evidence requires exact unique complete scoped results',async()=>{
  let result=[{id:scope.photoId}];
  const q={async query(sql:string,params:unknown[]){
    assert.match(sql,/customer_supplied_part_photos/);assert.match(sql,/for share/);
    assert.deepEqual(params,[scope.orderId,scope.scopeEpoch,[scope.photoId]]);return result;
  }} as unknown as Queryable;
  const p=new PgCustomerPartsPhotoEvidence();
  assert.equal(await p.check(q,actor,proof,[scope.photoId],'write'),true);
  result=[{id:id(99)}];assert.equal(await p.check(q,actor,proof,[scope.photoId],'read'),false);
  result=[];assert.equal(await p.check(q,actor,proof,[scope.photoId],'read'),false);
  assert.equal(await p.check(q,actor,proof,[scope.photoId,scope.photoId],'read'),false);
});
test('wrong actor and performer writes never query evidence',async()=>{
  const q={async query(){throw Error('must not query');}} as unknown as Queryable;
  const p=new PgCustomerPartsPhotoEvidence();
  assert.equal(await p.check(q,{...actor,userId:id(99)},proof,[scope.photoId],'read'),false);
  assert.equal(await p.check(q,actor,{...proof,role:'performer',canReplace:false,canReview:true},[scope.photoId],'write'),false);
});
test('unauthorized upload denied before sanitizer; scope changes during decode denied',async()=>{
  let allowed:PartsProof|null=null,decodes=0;
  const q={async query(){return [];},async one(){throw Error('must not write');}} as unknown as Queryable;
  const db={driver:'pg',async tx(fn:(q:Queryable)=>Promise<unknown>){return fn(q);}} as unknown as Db;
  const service=new CustomerSuppliedPartsPhotos(db,{async authorize(){return allowed;},async photos(){return true;}},
    {async sanitize(){decodes++;allowed={...proof,scopeEpoch:id(99)};return bytes;}},{active:()=>({id:'test-v1',key}),get:()=>key});
  await assert.rejects(service.upload(actor,scope.orderId,scope.scopeEpoch,scope.requestId,bytes));
  assert.equal(decodes,0);
  allowed=proof;
  await assert.rejects(service.upload(actor,scope.orderId,scope.scopeEpoch,scope.requestId,bytes));
  assert.equal(decodes,1);
});
test('unattached draft is never readable even in current scope',async()=>{
  const q={async query(sql:string){return [];},async one(sql:string){
    if(sql.includes('clock_timestamp'))return {ms:'1000'};
    throw Error('must not read photo bytes');
  }} as unknown as Queryable;
  const db={driver:'pg',async tx(fn:(q:Queryable)=>Promise<unknown>){return fn(q);}} as unknown as Db;
  const service=new CustomerSuppliedPartsPhotos(db,{async authorize(){return proof;},async photos(){throw Error('must not read evidence');}},
    {async sanitize(){throw Error('must not decode');}},{active:()=>({id:'test-v1',key}),get:()=>key});
  await assert.rejects(service.file(actor,scope.orderId,scope.scopeEpoch,scope.photoId),{code:'not_found'});
});
