import {test} from 'node:test';
import assert from 'node:assert/strict';
import type {Db,Queryable} from '../src/db/index.ts';
import {ConsultSpecialtyTermsStore} from '../src/services/consultSpecialtyTermsStore.ts';
const actor='00000000-0000-4000-8000-000000000001',id='00000000-0000-4000-8000-000000000002',v='00000000-0000-4000-8000-000000000003',p='00000000-0000-4000-8000-000000000004';
const scope={actorId:actor,clientId:actor,vehicleId:v},h='a'.repeat(64);
const consent={quoteId:id,specialty:'electric',tariffRevision:'consult-audit:12',total:95000,accepted:true as const};
const draft={description:'Synthetic',problem:null,paymentMethod:'invoice' as const};
function fixture(){
  let payment:string|null='policy:1',price=95000,legal='Synthetic legal text',vehicle='Truck',session=true,now=200,writes=0,txs=0;
  let row:Record<string,unknown>={id,actor_id:actor,client_id:actor,vehicle_id:v,specialty:consent.specialty,tariff_revision:consent.tariffRevision,
    total:consent.total,issued_ms:'100',expires_ms:'1000',order_id:null,pending_ms:null,terms_revision:null,terms_snapshot:null};
  const q={async query(sql:string,params:unknown[]){
    if(sql.includes('pg_advisory'))return [];
    if(sql.includes('from users'))return [{id:actor,roles:['client'],owner_id:null,fleet:null,phone:''}];
    if(sql.includes('from offers')){const a=params[0];return [{id:a==='client'?id:p,audience:a,version:'v1',body:legal,
      effective_at:'2026-01-01T00:00:00Z',published_at:'2026-01-01T00:00:00Z'}];}
    throw Error('unexpected query '+sql);
  },async one(sql:string,params:unknown[]=[]){
    if(sql.startsWith('select id,actor_id')&&sql.includes('consult_specialty_quotes'))return params[0]===id&&params[1]===actor&&params[2]===actor&&params[3]===v?{...row}:null;
    if(sql.includes('from sessions'))return session?{ok:1}:null;
    if(sql.includes('select id,owner_id,driver_id from vehicles'))return {id:v,owner_id:actor,driver_id:null};
    if(sql.includes('select id,brand,model,year from vehicles'))return {id:v,brand:vehicle,model:null,year:2020};
    if(sql.includes('from settings'))return {value:{}};
    if(sql.includes('from consents'))return {ok:1};
    if(sql.includes('clock_timestamp()::text as at'))return {at:'2026-12-02T00:00:00Z'};
    if(sql.includes('extract(epoch'))return {ms:String(now)};
    if(sql.startsWith('update consult_specialty_quotes set terms_revision')){writes++;row={...row,terms_revision:params[1],terms_snapshot:JSON.parse(String(params[2]))};return {id};}
    throw Error('unexpected one '+sql);
  }} as unknown as Queryable;
  const db={driver:'pg',async tx<T>(fn:(q:Queryable)=>Promise<T>){txs++;return fn(q);}} as Db;
  const store=new ConsultSpecialtyTermsStore(db,{approvedTariff:async()=>({enabled:true,revision:consent.tariffRevision,specialties:{electric:price}}),
    payment:async()=>payment},true);
  return {store,q,db,get writes(){return writes;},get txs(){return txs;},payment:(x:string|null)=>{payment=x;},price:(x:number)=>{price=x;},
    legal:()=>{legal='new legal text';},vehicle:()=>{vehicle='Changed';},expire:()=>{now=1000;},revoke:()=>{session=false;},
    pending:()=>{row.pending_ms='300';},corrupt:()=>{row.terms_snapshot={...row.terms_snapshot as object,total:1};}};
}
test('first immutable review is saved once, identical review recovers, changed draft requires new quote',async()=>{
  const f=fixture(),r=await f.store.prepare(scope,h,id,draft);assert.ok(r);
  assert.equal((await f.store.prepare(scope,h,id,draft))?.revision,r.revision);assert.equal(f.writes,1);
  assert.equal(await f.store.prepare(scope,h,id,{...draft,description:'changed'}),null);assert.equal(f.writes,1);
  assert.equal(await f.store.authority(h)(f.q,scope,consent,r.revision),true);
  f.pending();assert.equal(await f.store.prepare(scope,h,id,draft),null);
  assert.equal(await f.store.authority(h)(f.q,scope,consent,r.revision),true);
});
test('payment unavailable or no session never saves terms',async()=>{
  const f=fixture();f.payment(null);assert.equal(await f.store.prepare(scope,h,id,draft),null);assert.equal(f.writes,0);
  const g=fixture();g.revoke();assert.equal(await g.store.prepare(scope,h,id,draft),null);assert.equal(g.writes,0);
});
test('revalidation denies changed payment, vehicle, legal content, price, expiry, corrupt stored snapshot',async()=>{
  for(const action of ['payment','price','legal','vehicle','expire','revoke','corrupt'] as const){
    const f=fixture(),r=await f.store.prepare(scope,h,id,draft);assert.ok(r);
    if(action==='payment')f.payment('policy:2');else if(action==='price')f.price(95001);else f[action]();
    assert.equal(await f.store.authority(h)(f.q,scope,consent,r.revision),false,action);
  }
});
test('scope, session hash, consent and revision cannot be substituted',async()=>{
  const f=fixture(),r=await f.store.prepare(scope,h,id,draft);assert.ok(r);
  assert.equal(await f.store.authority(h)(f.q,{...scope,vehicleId:null},consent,r.revision),false);
  assert.equal(await f.store.authority('bad')(f.q,scope,consent,r.revision),false);
  assert.equal(await f.store.authority(h)(f.q,scope,{...consent,total:1},r.revision),false);
  assert.equal(await f.store.authority(h)(f.q,scope,consent,'consult-terms:'+'b'.repeat(64)),false);
});
