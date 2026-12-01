import test from 'node:test';
import assert from 'node:assert/strict';
import {readComponentServicePlanInSnapshot,type ComponentServiceAuthority} from '../src/services/fleetComponentServiceReport.ts';
import {CanonicalComponentCalendarSource} from '../src/services/canonicalComponentCalendarSource.ts';
import type {Queryable} from '../src/db/index.ts';
import type {AuthUser} from '../src/http/router.ts';
const id=(n:number)=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const actor:AuthUser={id:id(1),phone:'',name:'',roles:['client'],status:'active',owner_id:null};
const scope={organizationId:id(2),vehicleId:id(3)},now=100;
const common={atMs:10,odometerKm:100,reason:'confirmed',evidence:{sourceType:'inspection',sourceRef:id(7)}};
const events=[{sequence:1,event_id:id(4),actor_id:actor.id,recorded_at_ms:10,payload:{...common,kind:'registered',
  component:{componentId:id(5),kind:'aggregate',label:'Агрегат',manufacturer:null,article:null,serial:null}}},
  {sequence:2,event_id:id(6),actor_id:actor.id,recorded_at_ms:20,payload:{...common,atMs:20,kind:'installed',componentId:id(5),position:'A'}}];
const authority:ComponentServiceAuthority={read:async()=>{},evidence:async()=>({scope,coverage:'complete',
  policies:[{componentId:id(5),installationEventId:id(6),revisionId:id(8),source:'owner_confirmed',intervalDays:10,intervalKm:100,leadDays:1,leadKm:10}],
  odometer:null,cycleHistory:{coverage:'complete',cycles:[]}})};
const org={selectedOrganization:async()=>scope.organizationId,verify:async()=>true};
function db(missing=false){
  return {one:async(sql:string)=>sql.includes('with access as')?{authorized:true,vehicles:[{vehicleId:scope.vehicleId,label:'Тягач'}]}:
    missing?null:{vehicle_id:scope.vehicleId},query:async()=>events} as unknown as Queryable;
}
test('calendar reads exact same verified service plan in one supplied queryable',async()=>{
  const q=db(),r=await readComponentServicePlanInSnapshot(q,actor,scope,authority,now,100,true);
  assert.equal(r.status,'available');if(r.status!=='available')return;
  const source=new CanonicalComponentCalendarSource(authority,org,100);
  const s=await source.readAuthorized(q,actor,now);assert.equal(s?.coverage,'complete');
  assert.equal(s?.plans[0].items[0].dueAtMs,r.report.items[0].dueAtMs);
  assert.equal(s?.plans[0].items[0].policyRevisionId,id(8));
  assert.equal(await source.verifyCurrent(q,actor,s!),true);
});
test('missing stream is unavailable, no invented maintenance coverage',async()=>{
  const s=await new CanonicalComponentCalendarSource(authority,org,100).readAuthorized(db(true),actor,now);
  assert.equal(s?.coverage,'unavailable');assert.deepEqual(s?.plans,[]);
});
test('legacy source without verified cycle chain unavailable in calendar',async()=>{
  const legacy:ComponentServiceAuthority={...authority,evidence:async(...a)=>{
    const e=await authority.evidence(...a);return e?{...e,cycleHistory:undefined}:null;
  }};
  const s=await new CanonicalComponentCalendarSource(legacy,org,100).readAuthorized(db(),actor,now);
  assert.equal(s?.coverage,'unavailable');
});
test('organization grant failure never returns authorized plan',async()=>{
  const source=new CanonicalComponentCalendarSource(authority,{...org,verify:async()=>false},100);
  assert.equal(await source.readAuthorized(db(),actor,now),null);
});
