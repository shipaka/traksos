import {test} from 'node:test';
import assert from 'node:assert/strict';
import type {Db,Queryable} from '../src/db/index.ts';
import {composeConsultSpecialty,type ConsultServerProviders} from '../src/services/consultSpecialtyComposition.ts';
import {defaultSettings} from '../src/domain/defaults.ts';
const actor='00000000-0000-4000-8000-000000000001',id='00000000-0000-4000-8000-000000000002',hash='a'.repeat(64);
const scope={actorId:actor,clientId:actor,vehicleId:null},binding={scope,sessionHash:hash};
const consent={quoteId:id,specialty:'electric',tariffRevision:'r1',total:95000,accepted:true as const};
const settings={enabled:true,production:true,sandbox:false,ttlMs:1000};
function fixture(){
  let row:Record<string,unknown>={id,client_id:actor,actor_id:actor,vehicle_id:null,specialty:'electric',tariff_revision:'r1',total:95000,issued_ms:'1000',expires_ms:'2000',order_id:null,pending_ms:null,pending_terms_revision:null};
  let written:string|null=null,allowTerms=true,allowVerify=true,writeRevision='',termChecks=0,txs=0,admit=true;
  const lanes:unknown[]=[];
  const q={
    async query(sql:string){
      if(sql.includes('from users'))return [{id:actor,roles:['client'],owner_id:null,fleet:null,phone:'+70000000001'}];
      if(sql.includes('advisory'))return [];
      if(sql.includes('from consult_specialty_quotes'))return row.pending_ms!==null?[{...row}]:[];
      throw new Error('unexpected query '+sql);
    },
    async one(sql:string,p:unknown[]=[]){
      if(sql.includes('clock_timestamp()')&&!sql.includes('sessions'))return {ms:'1500'};
      if(sql.includes('from sessions'))return {ok:1};
      if(sql.includes('from settings'))return {value:defaultSettings.pricing};
      if(sql.startsWith('select')&&sql.includes('from consult_specialty_quotes'))return {...row};
      if(sql.startsWith('update consult_specialty_quotes set pending_ms')){
        if(row.pending_ms!==null)return null;
        row={...row,pending_ms:String(p[1]),pending_terms_revision:p[2]};return {id};
      }
      if(sql.startsWith('select id from orders'))return written===p[0]?{id:written}:null;
      if(sql.startsWith('update consult_specialty_quotes set order_id')){
        if(row.pending_ms!==String(p[3])||row.pending_terms_revision!==p[4])return null;
        row={...row,order_id:p[1],consumed_ms:String(p[2])};return {id};
      }
      throw new Error('unexpected SQL '+sql);
    }
  } as unknown as Queryable;
  const db={driver:'pg',async tx<T>(fn:(q:Queryable)=>Promise<T>){
    txs++;const before={...row},prev=written;try{return await fn(q);}catch(e){row=before;written=prev;throw e;}
  }} as Db;
  const p:ConsultServerProviders={
    db,auth:{async authenticate(){return null;}},
    async admission(s,h,l){lanes.push([s,h,l]);return admit;},
    async approvedTariff(){return {enabled:true,revision:'r1',specialties:{electric:95000}};},
    async terms(tx,s,c,r){assert.equal(tx,q);assert.deepEqual(s,scope);assert.deepEqual(c,consent);termChecks++;return allowTerms&&r==='full-r1';},
    async spendFence(){throw new Error('owner has no fleet fence');},
    async writeOrder(tx,orderId,quote,t,r){assert.equal(tx,q);assert.equal(quote.id,id);assert.equal(t.estimate.callOut,95000);assert.equal(t.clientFeePct,0);writeRevision=r;written=orderId;},
    async verifyOrder(tx,orderId,s,c,r){assert.equal(tx,q);assert.deepEqual(s,scope);assert.deepEqual(c,consent);return allowVerify&&orderId===written&&r===writeRevision;},
    now:()=>1500
  };
  return {p,lanes,api:composeConsultSpecialty(p,settings)!,get txs(){return txs;},get written(){return written;},get row(){return row;},get termChecks(){return termChecks;},get revision(){return writeRevision;},
    denyTerms:()=>{allowTerms=false;},denyVerify:()=>{allowVerify=false;},denyBudget:()=>{admit=false;}};
}
test('composition defaults off, rejects sandbox/non-PG, invalid TTL and missing provider',()=>{
  const f=fixture();
  for(const c of [{...settings,enabled:false},{...settings,sandbox:true},{...settings,production:false},{...settings,ttlMs:300001}])assert.equal(composeConsultSpecialty(f.p,c),null);
  assert.equal(composeConsultSpecialty({...f.p,db:{...f.p.db,driver:'mini' as const}},settings),null);
  assert.equal(composeConsultSpecialty({...f.p,terms:undefined as unknown as ConsultServerProviders['terms']},settings),null);
  assert.equal(f.txs,0);
});
test('admission separates all lanes, never includes vehicle or touches database itself',async()=>{
  const f=fixture();
  for(const l of ['issue','consent','receipt','pending_reserve'] as const)assert.equal(await f.api.reserve(binding,l),true);
  assert.equal(await f.api.reservePendingRead!({scope:{actorId:actor,clientId:actor},sessionHash:hash}),true);
  assert.deepEqual(f.lanes.map(x=>(x as unknown[])[2]),['issue','consent','receipt','pending_reserve','pending_read']);
  assert.ok(f.lanes.every(x=>!Object.hasOwn((x as object[])[0],'vehicleId')));
  f.denyBudget();assert.equal(await f.api.reserve(binding,'consent'),false);assert.equal(f.txs,0);
});
test('real candidate components require reservation before insert and pass revision into canonical writer',async()=>{
  const f=fixture();
  assert.deepEqual(await f.api.consume!(binding,consent,'full-r1'),{status:'requote'});
  assert.equal(f.written,null);
  assert.equal(await f.api.reservePending!(binding,consent,'full-r1'),true);
  const r=await f.api.consume!(binding,consent,'full-r1');
  assert.equal(r.status,'created');assert.equal(f.revision,'full-r1');assert.equal(f.row.order_id,f.written);
  assert.equal(f.row.pending_terms_revision,'full-r1');assert.ok(f.termChecks>=3);
  assert.deepEqual(await f.api.consume!(binding,consent,'full-r1'),{status:'already_used'});
});
test('denied terms prevent reserve and denied persisted verification rolls back link and order',async()=>{
  const f=fixture();f.denyTerms();assert.equal(await f.api.reservePending!(binding,consent,'full-r1'),false);
  const g=fixture();assert.equal(await g.api.reservePending!(binding,consent,'full-r1'),true);g.denyVerify();
  await assert.rejects(g.api.consume!(binding,consent,'full-r1'),/consult_reserved_order_terms_mismatch/);
  assert.equal(g.written,null);assert.equal(g.row.order_id,null);assert.equal(g.row.pending_terms_revision,'full-r1');
});
test('historical recovery does not invoke purchase terms, invalid sessions do not open transactions',async()=>{
  const f=fixture();await f.api.reservePending!(binding,consent,'full-r1');const n=f.termChecks;f.denyTerms();
  assert.deepEqual(await f.api.readPending!({scope,sessionHash:hash}),{scope:{actorId:actor,clientId:actor},body:{...consent,vehicleId:null}});
  assert.equal(f.termChecks,n);const txs=f.txs;
  assert.equal(await f.api.readPending!({scope,sessionHash:'bad'}),null);
  assert.deepEqual(await f.api.consume!({...binding,sessionHash:'bad'},consent,'full-r1'),{status:'requote'});
  assert.equal(f.txs,txs);
});
