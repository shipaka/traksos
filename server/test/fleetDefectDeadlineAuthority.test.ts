import test from 'node:test';
import assert from 'node:assert/strict';
import type {Queryable} from '../src/db/index.ts';
import type {AuthUser} from '../src/http/router.ts';
import {FleetDefectDeadlineAuthority,bindDefectDeadlineSource,readDefectDeadlineCohort,type DefectDeadlineGrantProvider} from '../src/services/fleetDefectDeadlineAuthority.ts';
import type {DefectDeadlineSource} from '../src/services/fleetDefectDeadlineReport.ts';
const id=(n:number)=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const actor:AuthUser={id:id(2),phone:'',name:null,roles:['client'],status:'active',owner_id:null};
const scope={organizationId:id(1),audience:'mechanic' as const};
const row={actorId:actor.id,...scope,membershipId:id(3),ownerMembershipId:id(4),ownerId:id(5),
  vehicles:[{vehicleId:id(7),scopeId:id(9)},{vehicleId:id(6),scopeId:id(8)}]};
const status=(n:number)=>(e:unknown)=>typeof e==='object'&&e!==null&&'status' in e&&e.status===n;
function db(value:unknown){
  return {async query(){return [];},async one(sql:string,params:unknown[]){
    assert.ok(sql.includes('invalidated_at is null'));assert.ok(sql.includes('revoked_at is null'));
    assert.ok(sql.includes('sibling.created_by=u.id'));assert.deepEqual(params,[actor.id,scope.organizationId,scope.audience]);return value;
  }} as Queryable;
}
const grant=(patch:Record<string,unknown>={}):DefectDeadlineGrantProvider=>({async read(_q,_a,c){
  return {...c,sessionEpoch:'session-1',grantEpoch:'read-1',
    vehicles:c.vehicles.map(v=>({...v,ownershipEpoch:'own-1',defectReadEpoch:'read-1'})),...patch};
}});
test('canonical cohort sorted and exact proof stable despite source row order',async()=>{
  const a=new FleetDefectDeadlineAuthority(grant());
  const first=await a.read(db(row),actor,scope);
  const second=await a.read(db({...row,vehicles:[...row.vehicles].reverse()}),actor,scope);
  assert.deepEqual(first,second);assert.match(first.scopeStamp,/^[a-f0-9]{64}$/);
});
test('foreign, missing, duplicate and revoked scope fail closed',async()=>{
  for(const raw of [null,{...row,organizationId:id(99)},{...row,vehicles:[row.vehicles[0],row.vehicles[0]]},
    {...row,vehicles:[{vehicleId:id(6),scopeId:null}]}])
    await assert.rejects(readDefectDeadlineCohort(db(raw),actor,scope),status(403));
});
test('independent grant required and exact cohort receipt cannot be widened',async()=>{
  for(const g of [{read:async()=>null},grant({actorId:id(99)}),grant({vehicles:[]}),grant({grantEpoch:''})])
    await assert.rejects(new FleetDefectDeadlineAuthority(g).read(db(row),actor,scope),status(403));
});
test('session, independent read and ownership generation changes alter the stamp',async()=>{
  const a=await new FleetDefectDeadlineAuthority(grant()).read(db(row),actor,scope);
  for(const g of [grant({sessionEpoch:'session-2'}),grant({grantEpoch:'read-2'}),
    grant({vehicles:row.vehicles.map(v=>({...v,ownershipEpoch:'own-2',defectReadEpoch:'read-1'}))})]){
    const b=await new FleetDefectDeadlineAuthority(g).read(db(row),actor,scope);
    assert.notEqual(a.scopeStamp,b.scopeStamp);
  }
});
test('new mechanic scope generation changes proof after revoke and regrant',async()=>{
  const a=new FleetDefectDeadlineAuthority(grant()),first=await a.read(db(row),actor,scope);
  const second=await a.read(db({...row,vehicles:[{...row.vehicles[0],scopeId:id(12)},row.vehicles[1]]}),actor,scope);
  assert.notEqual(first.scopeStamp,second.scopeStamp);
});
test('source must disclose only exact full vehicle cohort; no truncated or extra cohort',async()=>{
  const auth=new FleetDefectDeadlineAuthority(grant()),q=db(row);
  const vehicles=row.vehicles.map(v=>({vehicleId:v.vehicleId,label:'Тягач'}));
  const source=(items:typeof vehicles,complete=true):DefectDeadlineSource=>({async read(_q,_a,r,t){
    return {authorizedAudience:r.audience,snapshot:{...scope,asOfMs:t,vehicles:{complete,items},defects:null}};
  }});
  const request={...scope,period:null};
  assert.equal((await bindDefectDeadlineSource(source(vehicles),auth).read(q,actor,request,1)).snapshot.defects,null);
  for(const s of [source(vehicles.slice(1)),source(vehicles,false),source([...vehicles,{vehicleId:id(99),label:'Чужой'}])])
    await assert.rejects(bindDefectDeadlineSource(s,auth).read(q,actor,request,1),status(409));
});
