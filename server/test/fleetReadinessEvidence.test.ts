import {test} from 'node:test';
import assert from 'node:assert/strict';
import type {Queryable} from '../src/db/index.ts';
import type {AuthUser} from '../src/http/router.ts';
import {projectReadinessObservation,FleetReadinessEvidenceSource} from '../src/services/fleetReadinessEvidence.ts';
import {fleetTechnicalReadiness} from '../src/domain/fleetTechnicalReadiness.ts';
const id=(n:number)=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const org=id(1),vehicleId=id(2),observationId=id(3),sourceRef=id(4);
const actor:AuthUser={id:id(5),name:null,phone:'',roles:['client'],status:'active',owner_id:null};
const o={fromMs:0,toMs:40,state:'down',sourceType:'repair_record',sourceRef,reason:'Подтверждённое наблюдение'};
const event=(sequence:number,payload:unknown)=>({sequence,event_id:id(10+sequence),actor_id:actor.id,at_ms:40+sequence,payload});
const recorded=event(1,{kind:'recorded',observation:o}),confirmed=event(2,{kind:'confirmed',basis:'Проверено'});
const withdrawn=event(3,{kind:'withdrawn',reason:'Исправление'});
test('recorded, confirmed and withdrawn are distinct; original evidence preserved',()=>{
  assert.equal(projectReadinessObservation([recorded],100).state,'recorded');
  assert.equal(projectReadinessObservation([recorded,confirmed],100).state,'confirmed');
  const p=projectReadinessObservation([recorded,confirmed,withdrawn],100);
  assert.equal(p.state,'withdrawn');assert.equal(p.events.length,3);assert.equal(p.roadworthiness,'not_assessed');
});
test('future intervals, missing history and duplicate confirmation are refused',()=>{
  assert.throws(()=>projectReadinessObservation([{...recorded,at_ms:39}],100),/invalid_readiness_history/);
  assert.throws(()=>projectReadinessObservation([confirmed],100),/invalid_readiness_history/);
  assert.throws(()=>projectReadinessObservation([recorded,confirmed,event(3,{kind:'confirmed',basis:'Повтор'})],100),/invalid_readiness_history/);
});
const period={fromMs:0,toMs:100};
function fixture(history:unknown[],complete=true){
  let reads=0;
  const q={async query(sql:string,p:unknown[]){
    reads++;assert.deepEqual(p,[org,[vehicleId],0,100]);assert.match(sql,/left join/);
    return history.map(e=>({...e as object,vehicle_id:vehicleId,observation_id:observationId,from_ms:0,to_ms:40,source_type:'repair_record',source_ref:sourceRef}));
  }} as unknown as Queryable;
  const source=new FleetReadinessEvidenceSource({async read(tx,a,o,p){
    assert.equal(tx,q);assert.equal(a.id,actor.id);assert.equal(o,org);assert.deepEqual(p,period);
    return {complete,organizationId:org,members:[{vehicleId,fromMs:0,toMs:100}]};
  }});
  return {q,source,reads:()=>reads};
}
test('only confirmed current observations count; unobserved time is unknown',async()=>{
  for(const [history,downMs] of [[[recorded],0],[[recorded,confirmed],40],[[recorded,confirmed,withdrawn],0]] as const){
    const f=fixture([...history]),s=await f.source.read(f.q,actor,org,period,100);
    assert.ok(s);const r=fleetTechnicalReadiness(period,s.members,s.evidence);
    assert.equal(r.downMs,downMs);assert.equal(r.unknownMs,100-downMs);
  }
});
test('incomplete historical membership refuses denominator and skips evidence',async()=>{
  const f=fixture([recorded,confirmed],false);
  assert.equal(await f.source.read(f.q,actor,org,period,100),null);assert.equal(f.reads(),0);
});
