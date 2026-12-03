import {test} from 'node:test';
import assert from 'node:assert/strict';
import type {Db,Queryable} from '../src/db/index.ts';
import {forbidden,type AuthUser} from '../src/http/router.ts';
import {FleetDefectStore,type DefectAuthorization} from '../src/services/fleetDefectStore.ts';

const uuid=(n:number)=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const actor:AuthUser={id:uuid(1),phone:'',name:null,roles:['client'],status:'active',owner_id:null};
const scope={organizationId:uuid(2),vehicleId:uuid(3),defectId:uuid(4)};
const create={eventId:uuid(5),expectedVersion:0,action:{kind:'reported',description:'Дефект узла'}};
const error=(code:string)=>(e:unknown)=>typeof e==='object'&&e!==null&&'code' in e&&e.code===code;
function fixture(){
  let exists=false,allowed=true,writes=0;
  let rows:any[]=[];
  const q={
    async one(sql:string){assert.match(sql,/fleet_defects/);return exists?{defect_id:scope.defectId}:null;},
    async query(sql:string,params:unknown[]){
      assert.deepEqual(params.slice(0,3),[scope.organizationId,scope.vehicleId,scope.defectId]);
      if(sql.includes('insert into fleet_defects')){exists=true;return [];}
      if(sql.includes('select sequence'))return rows;
      if(sql.includes('insert into fleet_defect_events')){
        writes++;
        rows.push({sequence:params[3],event_id:params[4],actor_id:params[5],at_ms:params[6],payload:JSON.parse(String(params[7]))});
        return [];
      }
      throw Error('unexpected query');
    },
  } as unknown as Queryable;
  const db={tx:async<T>(fn:(q:Queryable)=>Promise<T>)=>{
    const before=[...rows],old=exists;
    try{return await fn(q);}catch(e){rows=before;exists=old;throw e;}
  }} as Db;
  const acl:DefectAuthorization={
    async read(tx,a,s){assert.equal(tx,q);assert.equal(a.id,actor.id);assert.deepEqual(s,scope);if(!allowed)throw forbidden();},
    async write(tx,a,s){assert.equal(tx,q);assert.equal(a.id,actor.id);assert.deepEqual(s,scope);if(!allowed)throw forbidden();},
  };
  return {db,acl,store:new FleetDefectStore(db,acl,()=>100),revoke:()=>{allowed=false;},writes:()=>writes};
}
test('new report is stored once and reloaded; lost acknowledgement is replayable',async()=>{
  const f=fixture(),first=await f.store.append(actor,scope,create);
  assert.equal(first.version,1);assert.equal(first.replayed,false);
  const retry=await f.store.append(actor,scope,create);
  assert.equal(retry.replayed,true);assert.equal(f.writes(),1);
  assert.equal((await f.store.read(actor,scope)).defect.description,'Дефект узла');
  assert.equal(first.defect.history[0].actorId,actor.id);
});
test('changed payload under same event ID and stale revision are rejected',async()=>{
  const f=fixture();await f.store.append(actor,scope,create);
  await assert.rejects(f.store.append(actor,scope,{...create,action:{...create.action,description:'Другой дефект'}}),error('defect_event_id_reused'));
  await assert.rejects(f.store.append(actor,scope,{eventId:uuid(6),expectedVersion:0,action:{kind:'triaged',priority:'urgent',reason:'Осмотр'}}),error('defect_version_changed'));
  assert.equal(f.writes(),1);
});
test('revocation blocks retry and reads; missing guard never grants access',async()=>{
  const f=fixture();await f.store.append(actor,scope,create);f.revoke();
  await assert.rejects(f.store.append(actor,scope,create),error('forbidden'));
  await assert.rejects(f.store.read(actor,scope),error('forbidden'));
  await assert.rejects(new FleetDefectStore(f.db).read(actor,scope),error('forbidden'));
});
test('invalid transition and client-supplied actor/time are rejected without writes',async()=>{
  const f=fixture();await f.store.append(actor,scope,create);
  await assert.rejects(f.store.append(actor,scope,{eventId:uuid(6),expectedVersion:1,action:{kind:'confirmed',evidenceRef:uuid(7),reason:'Осмотр'}}),error('confirmation_required'));
  await assert.rejects(f.store.append(actor,scope,{...create,actorId:uuid(8),atMs:1}),error('invalid_defect_command'));
  assert.equal(f.writes(),1);
});
