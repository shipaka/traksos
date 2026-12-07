import assert from 'node:assert/strict';
import test from 'node:test';
import type {Db,Queryable} from '../src/db/index.ts';
import {CustomerSuppliedPartsStore,replayCustomerParts,type PartsProof,type PartsEvent,type PartsActor} from '../src/services/customerSuppliedPartsStore.ts';
import {createCustomerPartsAuthority} from '../src/services/customerSuppliedPartsAuthority.ts';
const id=(n:number)=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const binding={orderId:id(1),clientId:id(2),vehicleId:id(3)};
const scopeEpoch=id(4), assignment={performerId:id(5),epoch:id(6)};
const client={userId:id(2),sessionHash:'a'.repeat(64)},master={userId:id(5),sessionHash:'b'.repeat(64)};
const part={id:id(7),name:'Фильтр',article:null,quantity:1,condition:'new',photoIds:[]};
const replace={action:'replace' as const,scopeEpoch,requestId:id(8),expectedRevision:0,items:[part]};
const review={action:'review' as const,scopeEpoch,assignmentEpoch:assignment.epoch,requestId:id(9),expectedRevision:1,
  review:{partId:part.id,decision:'compatible' as const,note:null}};
const event:PartsEvent={binding,scopeEpoch,actorId:client.userId,role:'client',assignment,atMs:100,command:replace};
function setup(){
  const rows:{revision:number;event:PartsEvent}[]=[];
  let proof:PartsProof|null={binding,scopeEpoch,actorId:client.userId,role:'client',assignment,canReplace:true,canReview:false};
  let calls=0, denyAt=Infinity, photoOk=false;
  const q={
    async query(sql:string,params?:unknown[]){
      if(sql.includes('pg_advisory_xact_lock'))return [];
      if(sql.includes('select revision,event'))return rows.filter(r=>r.event.scopeEpoch===params?.[1]);
      throw Error('unexpected query '+sql);
    },
    async one(sql:string,params?:unknown[]){
      if(sql.includes('clock_timestamp'))return {ms:'1000'};
      if(sql.includes('insert into customer_supplied_part_events')){
        const row={revision:params?.[2] as number,event:JSON.parse(params?.[4] as string)};
        rows.push(row);return {revision:row.revision};
      }
      throw Error('unexpected one '+sql);
    }
  } as unknown as Queryable;
  const db={driver:'pg',tx:async <T>(fn:(q:Queryable)=>Promise<T>)=>{
    const len=rows.length;try{return await fn(q);}catch(e){rows.splice(len);throw e;}
  }} as Db;
  const service=new CustomerSuppliedPartsStore(db,{async authorize(){return ++calls>=denyAt?null:proof;},
    async photos(){return photoOk;}});
  return {service,rows,setProof:(p:PartsProof|null)=>{proof=p;},denyAt:(n:number)=>{denyAt=calls+n;},allowPhotos:()=>{photoOk=true;}};
}
test('complete replay rejects missing, duplicated, foreign or future events',()=>{
  assert.equal(replayCustomerParts(binding,scopeEpoch,[event],100).snapshot?.revision,1);
  assert.throws(()=>replayCustomerParts(binding,scopeEpoch,[event,event],100));
  assert.throws(()=>replayCustomerParts(binding,scopeEpoch,[{...event,command:{...replace,expectedRevision:1}}],100));
  assert.throws(()=>replayCustomerParts(binding,scopeEpoch,[{...event,binding:{...binding,vehicleId:id(10)}}],100));
  assert.throws(()=>replayCustomerParts(binding,scopeEpoch,[event],99));
  assert.throws(()=>replayCustomerParts(binding,scopeEpoch,Array(501).fill(event),100));
});
test('same command retry yields historical acknowledgement, changed payload conflicts',async()=>{
  const {service,rows}=setup();
  assert.deepEqual(await service.execute(client,binding.orderId,replace),{recordedRevision:1,duplicate:false});
  assert.deepEqual(await service.execute(client,binding.orderId,replace),{recordedRevision:1,duplicate:true});
  await assert.rejects(service.execute(client,binding.orderId,{...replace,items:[]}),/customer_parts_request_conflict/);
  assert.equal(rows.length,1);
});
test('revoked current authority prevents retry and new commands',async()=>{
  const s=setup();
  await s.service.execute(client,binding.orderId,replace);
  s.setProof(null);
  await assert.rejects(s.service.execute(client,binding.orderId,replace));
  await assert.rejects(s.service.read(client,binding.orderId));
  assert.equal(s.rows.length,1);
});
test('late authority loss prevents insert, read and duplicate acknowledgement',async()=>{
  const s=setup();s.denyAt(3);
  await assert.rejects(s.service.execute(client,binding.orderId,replace));
  assert.equal(s.rows.length,0);
  const t=setup();await t.service.execute(client,binding.orderId,replace);t.denyAt(2);
  await assert.rejects(t.service.read(client,binding.orderId));
  await assert.rejects(t.service.execute(client,binding.orderId,replace));
});
test('photo IDs are never accepted as ownership proof',async()=>{
  const s=setup(),withPhoto={...replace,items:[{...part,photoIds:[id(11)]}]};
  await assert.rejects(s.service.execute(client,binding.orderId,withPhoto));
  assert.equal(s.rows.length,0);
  s.allowPhotos();await s.service.execute(client,binding.orderId,withPhoto);
  assert.equal((await s.service.read(client,binding.orderId)).items.length,1);
});
test('review permissions and assignment epoch block delayed review and stale display',async()=>{
  const s=setup();
  await s.service.execute(client,binding.orderId,replace);
  await assert.rejects(s.service.execute(client,binding.orderId,review));
  const performer:PartsProof={binding,scopeEpoch,actorId:master.userId,role:'performer',assignment,canReplace:false,canReview:true};
  s.setProof(performer);
  await s.service.execute(master,binding.orderId,review);
  assert.equal((await s.service.read(master,binding.orderId)).reviews.length,1);
  s.setProof({...performer,assignment:{...assignment,epoch:id(12)}});
  assert.equal((await s.service.read(master,binding.orderId)).reviews.length,0);
  await assert.rejects(s.service.execute(master,binding.orderId,review));
  await assert.rejects(s.service.execute(master,binding.orderId,{...review,requestId:id(13),expectedRevision:2}));
});
test('scope change rejects delayed client list even at revision zero',async()=>{
  const s=setup();
  s.setProof({binding,scopeEpoch:id(15),actorId:client.userId,role:'client',assignment,canReplace:true,canReview:false});
  await assert.rejects(s.service.execute(client,binding.orderId,replace));
  assert.equal(s.rows.length,0);
});
test('authority adapter refuses former driver and closed order before generation provider',async()=>{
  let status='working',driverId=id(20),generationCalls=0;
  const driver:PartsActor={userId:id(21),sessionHash:'c'.repeat(64)};
  const q={async one(sql:string){
    if(sql.includes('from orders'))return {order_id:binding.orderId,client_id:binding.clientId,created_by:driver.userId,vehicle_id:binding.vehicleId,performer_id:assignment.performerId,status,service:'diag'};
    if(sql.includes('from vehicles'))return {driver_id:driverId};
    if(sql.includes('join sessions'))return {roles:['driver'],owner_id:binding.clientId};
    if(sql.includes('from users'))return {roles:['client'],owner_id:null};
    throw Error('unexpected query');
  }} as unknown as Queryable;
  const authority=createCustomerPartsAuthority({async current(){generationCalls++;return {binding,scopeEpoch,assignment};}},{async check(){return false;}});
  assert.equal(await authority.authorize(q,driver,binding.orderId),null);
  assert.equal(generationCalls,0);
  driverId=driver.userId;
  assert.equal((await authority.authorize(q,driver,binding.orderId))?.role,'driver');
  status='completed';
  assert.equal(await authority.authorize(q,driver,binding.orderId),null);
  assert.equal(generationCalls,1);
});
