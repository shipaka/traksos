import test from 'node:test';
import assert from 'node:assert/strict';
import type {Db,Queryable} from '../src/db/index.ts';
import {Router} from '../src/http/router.ts';
import {registerNextWorkModule,type NextWorkModuleConfig,type NextWorkModuleDeps} from '../src/http/nextWorkModule.ts';
import {NextWorkRegionalAuthority} from '../src/services/nextWorkRegionalAuthority.ts';
import {NEXT_WORK_HINT_PATH} from '../src/http/nextWorkExistingInviteHintRoutes.ts';
import {NEXT_WORK_CONSENT_PATH} from '../src/http/nextWorkInviteConsentRoutes.ts';
const cap={globalPerMinute:20,actorPerMinute:5,sessionPerMinute:3};
const config:NextWorkModuleConfig={production:true,sandbox:false,schemaReady:true,managementEnabled:true,hintsEnabled:true,
  termsVersion:'v1',completionWindowMs:30000,hintBudget:{enabled:true,...cap},
  ordinaryProof:{enabled:true,maxLocationAgeMs:30000},maxHintLeaseMs:10000,
  consentBudget:{enabled:true,lanes:{read:cap,enable:cap,withdraw:cap}},
  retention:{enabled:false,retentionMinutes:10,batchSize:20}};
const db:Db={driver:'pg',async query(){throw Error('unexpected');},async one(){throw Error('unexpected');},
  async tx(){throw Error('unexpected');},async exec(){throw Error('unexpected');},async close(){}};
const deps:NextWorkModuleDeps={db,auth:{async authenticate(){return null;}},
  consentAuthority:{async permitsRead(){return false;},async permitsChange(){return false;}},
  remaining:{async permits(){return false;}},now:()=>1000};
test('module refuses sandbox, unready schema, non-PG and absent management',()=>{
  for(const patch of [{sandbox:true},{schemaReady:false},{managementEnabled:false},{production:false}]){
    const r=new Router();assert.equal(registerNextWorkModule(r,deps,{...config,...patch}).kind,'disabled');
    assert.equal(r.match('POST',NEXT_WORK_HINT_PATH),null);assert.equal(r.match('GET',NEXT_WORK_CONSENT_PATH),null);
  }
  const r=new Router();assert.equal(registerNextWorkModule(r,{...deps,db:{...db,driver:'mini'}},config).kind,'disabled');
});
test('management retained when recommendation rollout or hint limits unavailable',()=>{
  for(const patch of [{hintsEnabled:false},{hintBudget:{...config.hintBudget,enabled:false}},
    {maxHintLeaseMs:undefined},{maxHintLeaseMs:60001},{ordinaryProof:undefined},{ordinaryProof:{enabled:false,maxLocationAgeMs:30000}},
    {ordinaryProof:{enabled:true,maxLocationAgeMs:300001}}]){
    const r=new Router();assert.equal(registerNextWorkModule(r,deps,{...config,...patch}).kind,'management_only');
    assert.ok(r.match('GET',NEXT_WORK_CONSENT_PATH));assert.ok(r.match('POST',NEXT_WORK_CONSENT_PATH));
    assert.equal(r.match('POST',NEXT_WORK_HINT_PATH),null);
  }
});
test('explicit complete composition installs exactly candidate lanes without DB operations',()=>{
  const r=new Router();assert.equal(registerNextWorkModule(r,deps,config).kind,'ready');
  assert.deepEqual(r.match('POST',NEXT_WORK_HINT_PATH)?.route.auth,['master']);
  assert.deepEqual(r.match('POST',NEXT_WORK_CONSENT_PATH)?.route.auth,['master']);
  assert.equal(registerNextWorkModule(r,deps,config).kind,'disabled');
});
const id=(n:number)=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const scope={performerId:id(1),completedOrderId:id(2),sessionHash:'ab'.repeat(32)};
const row={service:'electric',location_region:'spb',zone_id:'spb',address:'Санкт-Петербург',
  lat:59.934,lng:30.315,vehicle_id:id(5),client_id:id(6),created_by:id(6)};
function region(rows:unknown[],permit=true){
  let called=0;
  const q:Queryable={async query<T>():Promise<T[]>{throw Error('unexpected');},
    async one<T>():Promise<T|null>{return (rows.shift()??null) as T|null;}};
  const svc=new NextWorkRegionalAuthority({async permits(tx,s,d,o){
    assert.equal(tx,q);assert.deepEqual(s,scope);assert.equal(d,id(3));assert.equal(o,id(4));
    called++;return permit;
  }});
  return {run:()=>svc.permits(q,scope,id(3),id(4)),calls:()=>called};
}
test('canonical regional coverage and independent remaining authority must both pass',async()=>{
  const h=region([row,row]);assert.equal(await h.run(),true);assert.equal(h.calls(),1);
  const denied=region([row],false);assert.equal(await denied.run(),false);
  for(const r of [{...row,location_region:'other'},{...row,zone_id:'gat'},
    {...row,address:'Москва'},{...row,vehicle_id:null}]){
    const bad=region([r]);assert.equal(await bad.run(),false);assert.equal(bad.calls(),0);
  }
});
test('regional or vehicle evidence changed during independent check denies',async()=>{
  for(const after of [null,{...row,vehicle_id:id(7)},{...row,address:'Санкт-Петербург, другой адрес'}]){
    const h=region([row,after]);assert.equal(await h.run(),false);
  }
});
