import assert from 'node:assert/strict';
import test from 'node:test';
import {createHash} from 'node:crypto';
import type {Db,Queryable} from '../src/db/index.ts';
import {CustomerSuppliedPartsPhotos,openCustomerPartsJpeg} from '../src/services/customerSuppliedPartsPhotos.ts';
import type {PartsProof,PartsActor,PartsEvent} from '../src/services/customerSuppliedPartsStore.ts';

const id=(n:number)=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const actor:PartsActor={userId:id(1),sessionHash:'a'.repeat(64)};
const binding={clientId:actor.userId,orderId:id(2),vehicleId:id(3)};
const scopeEpoch=id(4),requestId=id(5);
const key=Buffer.alloc(32,23);
const jpeg=(fill=17)=>{const b=Buffer.alloc(1024,fill);b.set([255,216,255]);b.set([255,217],1022);return b;};
// Envelope fixtures only; real image decoding tested by worker acceptance.
function setup(){
  let proof:PartsProof|null={actorId:actor.userId,binding:{...binding},scopeEpoch,role:'client',assignment:null,canReplace:true,canReview:false};
  const rows:Record<string,any>[]=[];
  const events:{revision:number;event:PartsEvent}[]=[];
  let sanitizeHook=(b:Buffer)=>b, beforeAuthorize=()=>{},countOverride:number|null=null,photoAllowed=true;
  let decodes=0,writes=0,queryCount=0;
  const q={
    async query(sql:string,params?:unknown[]){
      queryCount++;
      if(sql.includes('pg_advisory_xact_lock'))return [];
      if(sql.includes('select revision,event'))return events.filter(e=>e.event.scopeEpoch===params?.[1]);
      throw Error('unexpected query '+sql);
    },
    async one(sql:string,params:unknown[]=[]){
      queryCount++;
      if(sql.includes('clock_timestamp'))return {ms:'1000'};
      if(sql.includes('select id,sha256,size_bytes'))return rows.find(r=>r.order_id===params[0]&&r.scope_epoch===params[1]&&r.uploader_id===params[2]&&r.request_id===params[3]);
      if(sql.includes('count(*)'))return {n:countOverride??rows.filter(r=>r.order_id===params[0]).length};
      if(sql.includes('insert into customer_supplied_part_photos')){
        const names=['id','order_id','scope_epoch','uploader_id','request_id','key_id','sha256','size_bytes','iv','tag','ciphertext'];
        const row=Object.fromEntries(names.map((n,i)=>[n,params[i]]));
        rows.push(row);writes++;return {id:row.id};
      }
      if(sql.includes('from customer_supplied_part_photos where id='))return rows.find(r=>r.id===params[0]&&r.order_id===params[1]&&r.scope_epoch===params[2]);
      throw Error('unexpected one '+sql);
    }
  } as unknown as Queryable;
  const db={driver:'pg',async tx<T>(fn:(q:Queryable)=>Promise<T>){
    const len=rows.length;try{return await fn(q);}catch(e){rows.splice(len);throw e;}
  }} as Db;
  const service=new CustomerSuppliedPartsPhotos(db,{
    async authorize(){beforeAuthorize();return proof;},
    async photos(_q,_a,_p,ids){return photoAllowed&&ids.every(v=>rows.some(r=>r.id===v));}
  },{async sanitize(b){decodes++;return sanitizeHook(b);}},
  {active:()=>({id:'fixture-key',key}),get:k=>k==='fixture-key'?key:null});
  return {service,rows,events,setProof:(p:PartsProof|null)=>{proof=p;},proof:()=>proof!,
    onDecode:(fn:(b:Buffer)=>Buffer)=>{sanitizeHook=fn;},onAuthorize:(fn:()=>void)=>{beforeAuthorize=fn;},
    setCount:(n:number)=>{countOverride=n;},denyPhotos:()=>{photoAllowed=false;},
    counts:()=>({decodes,writes,queryCount}),
    upload:(b=jpeg(),req=requestId,a=actor)=>service.upload(a,binding.orderId,scopeEpoch,req,b),
    attach:(photoId:string)=>events.push({revision:1,event:{binding:{...binding},scopeEpoch,actorId:actor.userId,role:'client',assignment:null,atMs:100,
      command:{action:'replace',scopeEpoch,requestId:id(10),expectedRevision:0,items:[{id:id(11),name:'Фильтр',article:null,quantity:1,condition:'new',photoIds:[photoId]}]}}})
  };
}
test('exact retry reuses encrypted row, changed bytes conflict even at cap',async()=>{
  const s=setup();const first=await s.upload();
  assert.equal(first.duplicate,false);assert.equal(s.rows.length,1);
  s.setCount(24);
  assert.deepEqual(await s.upload(),{id:first.id,duplicate:true});
  await assert.rejects(s.upload(jpeg(18)),/customer_parts_photo_request_conflict/);
  await assert.rejects(s.upload(jpeg(),id(6)),/customer_parts_photo_limit/);
  assert.equal(s.rows.length,1);assert.equal(s.counts().writes,1);
  const row=s.rows[0];
  assert.notDeepEqual(row.ciphertext,jpeg());
  assert.equal(row.sha256,createHash('sha256').update(jpeg()).digest('hex'));
  assert.deepEqual(openCustomerPartsJpeg({orderId:binding.orderId,scopeEpoch,photoId:first.id,uploaderId:actor.userId,requestId,keyId:row.key_id,sha256:row.sha256,sizeBytes:row.size_bytes},row as any,key),jpeg());
});
test('same scope epoch but changed vehicle, assignment or role during decode denies insert',async()=>{
  for(const mutate of [
    (p:PartsProof)=>{Object.assign(p.binding,{vehicleId:id(99)});},
    (p:PartsProof)=>{p.assignment={performerId:id(90),epoch:id(91)};},
    (p:PartsProof)=>{p.role='driver';}
  ]){
    const s=setup();s.onDecode(b=>{mutate(s.proof());return b;});
    await assert.rejects(s.upload(),{code:'forbidden'});
    assert.equal(s.rows.length,0);
  }
});
test('caller mutation after invoking upload cannot change bytes or actor',async()=>{
  const s=setup(),bytes=jpeg(),a={...actor};
  const promise=s.upload(bytes,requestId,a);
  bytes.fill(0);a.userId=id(99);a.sessionHash='b'.repeat(64);
  const result=await promise;
  assert.equal(result.duplicate,false);
  assert.equal(s.rows[0].uploader_id,actor.userId);
  assert.equal(s.rows[0].sha256,createHash('sha256').update(jpeg()).digest('hex'));
});
test('malformed provider proof fails before decoding',async()=>{
  for(const change of [
    {assignment:{performerId:'bad',epoch:id(90)}},
    {assignment:undefined},
    {canReplace:1},
    {canReview:0}
  ]){
    const s=setup();s.setProof({...s.proof(),...change} as unknown as PartsProof);
    await assert.rejects(s.upload(),{code:'forbidden'});
    assert.equal(s.counts().decodes,0);
  }
});
test('attachment gates decrypt; removal and revoked evidence prevent reads',async()=>{
  const s=setup();const first=await s.upload();
  const read=()=>s.service.file(actor,binding.orderId,scopeEpoch,first.id);
  await assert.rejects(read(),{code:'not_found'});
  s.attach(first.id);
  assert.deepEqual(await read(),{mime:'image/jpeg',body:jpeg()});
  s.denyPhotos();await assert.rejects(read(),{code:'forbidden'});
  const previous=s.events[0].event;
  s.events.push({revision:2,event:{...previous,atMs:101,command:{action:'replace',scopeEpoch,requestId:id(12),expectedRevision:1,items:[]}}});
  await assert.rejects(read(),{code:'not_found'});
});
test('tampered stored ciphertext fails after authorized attachment',async()=>{
  const s=setup();const first=await s.upload();s.attach(first.id);
  s.rows[0].ciphertext[10]^=1;
  await assert.rejects(s.service.file(actor,binding.orderId,scopeEpoch,first.id));
});
