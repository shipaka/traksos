import {test} from 'node:test';
import assert from 'node:assert/strict';
import type {Db,Queryable} from '../src/db/index.ts';
import {readFleetLeaseCalendarLabels,sameFleetLeaseCalendarLabels} from '../src/services/fleetLeaseCalendarLabels.ts';
import {fleetLeaseCalendar,type LeaseCalendarAuthority} from '../src/services/fleetLeaseCalendar.ts';

const actorId='10000000-0000-4000-8000-000000000001',vehicle='10000000-0000-4000-8000-000000000002',
  another='10000000-0000-4000-8000-000000000003';
const good={vehicle_id:vehicle,brand:'DAF',model:'XF'};
function fixture(rows:unknown[]=[good]){
  let data=rows,queries=0;
  const q={query:async(sql:string,p:unknown[])=>{
    if(sql.startsWith('set '))return [];
    ++queries;assert.match(sql,/owner_id=\$1::uuid and id=any\(\$2::uuid\[\]\)/);
    assert.deepEqual(p,[actorId,[vehicle]]);assert.doesNotMatch(sql,/plate|vin|phone|select \*/);
    return data;
  },one:async()=>({allowed:true,today:'2026-12-01'})} as unknown as Queryable;
  const db={...q,driver:'pg',tx:async(fn:(q:Queryable)=>Promise<unknown>)=>fn(q)} as unknown as Db;
  return {q,db,set:(r:unknown[])=>{data=r;},queries:()=>queries};
}
test('exact owned IDs only, deduplicated and bounded projection',async()=>{
  const f=fixture(),m=await readFleetLeaseCalendarLabels(f.q,actorId,[vehicle,vehicle]);
  assert.deepEqual([...m!],[[vehicle,'DAF XF']]);
  assert.equal(await readFleetLeaseCalendarLabels(f.q,actorId,Array(501).fill(vehicle)),null);
  assert.equal(await readFleetLeaseCalendarLabels(f.q,actorId,['bad']),null);
  assert.equal((await readFleetLeaseCalendarLabels(f.q,actorId,[]))?.size,0);
  assert.equal(f.queries(),1);
});
test('foreign, missing, duplicate, or changed label set fails equality',async()=>{
  for(const rows of [[],[{...good,vehicle_id:another}],[good,good]]){
    const f=fixture(rows);assert.equal(await readFleetLeaseCalendarLabels(f.q,actorId,[vehicle]),null);
  }
  assert.equal(sameFleetLeaseCalendarLabels(new Map([[vehicle,null]]),new Map([[another,null]])),false);
  assert.equal(sameFleetLeaseCalendarLabels(new Map([[vehicle,'DAF XF']]),new Map([[vehicle,'DAF CF']])),false);
});
test('invalid free text is not returned, missing model is normal',async()=>{
  for(const row of [{...good,brand:'DAF\u202e'},{...good,model:'x'.repeat(80)},{...good,brand:null}]){
    const f=fixture([row]);assert.equal((await readFleetLeaseCalendarLabels(f.q,actorId,[vehicle]))?.get(vehicle),null);
  }
  const f=fixture([{...good,model:null}]);
  assert.equal((await readFleetLeaseCalendarLabels(f.q,actorId,[vehicle]))?.get(vehicle),'DAF');
});
const caller={actorId,sessionHash:'a'.repeat(64)},scope={organizationId:'org-a',authorityEpoch:'epoch-a',snapshotRevision:'rev-a'};
const evidence={scope,coverage:'complete' as const,revisions:[{organizationId:'org-a',authorityEpoch:'epoch-a',
  contractId:'contract-a',vehicleId:vehicle,kind:'leasing' as const,revision:1,state:'confirmed' as const,endOn:'2026-12-02'}]};
test('calendar label read is after authority and repeated in fresh transaction',async()=>{
  const f=fixture(),authority:LeaseCalendarAuthority={read:async()=>evidence,stillCurrent:async()=>true};
  const out=await fleetLeaseCalendar(f.db,caller,'2026-12-01','2026-12-02',authority,true);
  assert.equal(out.status,'complete');assert.equal(out.items[0]?.vehicle_label,'DAF XF');assert.equal(f.queries(),2);
  const old=await fleetLeaseCalendar(f.db,caller,'2026-12-01','2026-12-02',authority);
  assert.equal(old.items[0]?.vehicle_label,undefined);assert.equal(f.queries(),2);
});
test('label changes between transactions or revocation suppress entire response',async()=>{
  const f=fixture();let checks=0;
  const authority:LeaseCalendarAuthority={read:async()=>evidence,stillCurrent:async()=>{
    if(++checks===3)f.set([{...good,model:'CF'}]);return true;
  }};
  assert.equal((await fleetLeaseCalendar(f.db,caller,'2026-12-01','2026-12-02',authority,true)).status,'unavailable');
  const g=fixture();assert.equal((await fleetLeaseCalendar(g.db,caller,'2026-12-01','2026-12-02',{
    read:async()=>evidence,stillCurrent:async()=>false},true)).status,'unavailable');assert.equal(g.queries(),0);
});
