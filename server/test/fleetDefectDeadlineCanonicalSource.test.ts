import test from 'node:test';
import assert from 'node:assert/strict';
import type {Queryable} from '../src/db/index.ts';
import type {AuthUser} from '../src/http/router.ts';
import {createCanonicalDefectDeadlineSource,type DeadlineCanonicalFactory,type DeadlineCanonicalGrants} from '../src/services/fleetDefectDeadlineCanonicalSource.ts';
import {FleetDefectDeadlineAuthority} from '../src/services/fleetDefectDeadlineAuthority.ts';
const id=(n:number)=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const actor={id:id(2),phone:'',name:null,roles:['client'],status:'active',owner_id:null,defectSessionHash:'private'} satisfies AuthUser&{defectSessionHash:string};
const request={organizationId:id(1),audience:'mechanic' as const,period:null};
const cohort={actorId:actor.id,organizationId:request.organizationId,audience:request.audience,
  membershipId:id(3),ownerMembershipId:id(4),ownerId:id(5),
  vehicles:[{vehicleId:id(6),scopeId:id(8)},{vehicleId:id(7),scopeId:id(9)}]};
const q={async query(){return [];},async one(){return cohort;}} as Queryable;
const now=Date.parse('2026-12-03T08:00:00Z');
const authority=new FleetDefectDeadlineAuthority({async read(_q,_a,c){return {...c,sessionEpoch:'s',grantEpoch:'g',
  vehicles:c.vehicles.map(v=>({...v,ownershipEpoch:'o',defectReadEpoch:'d'}))};}});
const status=(n:number)=>(e:unknown)=>typeof e==='object'&&e!==null&&'status' in e&&e.status===n;
const snapshot={organizationId:request.organizationId,audience:request.audience,asOfMs:now,
  vehicles:{complete:true,items:cohort.vehicles.map(v=>({vehicleId:v.vehicleId,label:'Тягач'}))},defects:null,purchases:{private:'exclude'}};
const result={authorizedAudience:request.audience,snapshot,planning:{private:'exclude'}};
test('canonical grants bound to the exact snapshot and private fields stripped',async()=>{
  let captured:DeadlineCanonicalGrants|undefined;
  const factory:DeadlineCanonicalFactory=g=>({async read(db,a,r){
    captured=g;assert.equal('defectSessionHash' in a,false);
    assert.equal(await g.defectRegistry(db,a,r,[id(7),id(6)]),true);
    assert.equal(await g.procurementAggregate(db,a,r.organizationId),false);return result;
  }});
  const out=await createCanonicalDefectDeadlineSource(factory,authority).read(q,actor,request,now);
  assert.equal('planning' in out,false);assert.equal('purchases' in out.snapshot,false);
  assert.equal(out.snapshot.defects,null);
  await assert.rejects(captured!.defectRegistry(q,actor,request,[id(6),id(7)]),status(403));
});
test('partial, foreign or duplicate cohort, wrong scope, actor or transaction denied',async()=>{
  const variants=[
    {vehicles:[id(6)]},{vehicles:[id(6),id(99)]},{vehicles:[id(6),id(6)]},
    {request:{...request,audience:'owner' as const}},{request:{...request,period:{}}},
    {actor:{...actor,id:id(99)}},{q:{...q}}
  ];
  for(const v of variants){
    const factory:DeadlineCanonicalFactory=g=>({async read(){
      await g.defectRegistry(v.q??q,v.actor??actor,v.request??request,v.vehicles??[id(6),id(7)]);return result;
    }});
    await assert.rejects(createCanonicalDefectDeadlineSource(factory,authority).read(q,actor,request,now),status(403));
  }
});
test('source cannot skip or repeat explicit grant callback',async()=>{
  for(const twice of [false,true]){
    const factory:DeadlineCanonicalFactory=g=>({async read(db,a,r){
      if(twice){await g.defectRegistry(db,a,r,[id(6),id(7)]);await g.defectRegistry(db,a,r,[id(6),id(7)]);}
      return result;
    }});
    await assert.rejects(createCanonicalDefectDeadlineSource(factory,authority).read(q,actor,request,now),status(403));
  }
});
test('missing independent grant stops canonical factory before registry access',async()=>{
  const denied=new FleetDefectDeadlineAuthority({async read(){return null;}});
  let invoked=false;
  const factory:DeadlineCanonicalFactory=()=>{invoked=true;throw Error('must not open source');};
  await assert.rejects(createCanonicalDefectDeadlineSource(factory,denied).read(q,actor,request,now),status(403));
  assert.equal(invoked,false);
});
