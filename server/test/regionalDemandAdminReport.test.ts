import {test} from 'node:test';
import assert from 'node:assert/strict';
import {setup} from './helpers.ts';
import {readRegionalDemandAdminReport,buildRegionalReviewFlags} from '../src/services/regionalDemandAdminReport.ts';
import {supplyScopeHash,type FixedSupplyScope} from '../src/services/regionalPointSupplyHistory.ts';
import type {Db} from '../src/db/index.ts';

const scope:FixedSupplyScope={pointId:'spb-reference-01',region:'spb',zone:'spb',cadenceSeconds:3600,
  point:{service:'electric',lat:59.934,lng:30.315,brand:'DAF',groupTrip:false},
  policy:{radiusKm:30,maxLocationAgeMs:600000,cashDebtLimit:300000}};
const policy={minRecordedAbsences:2,minObservedBuckets:2,minZeroNearbyBuckets:1};
const from=new Date('2026-01-01T00:00:00Z'),until=new Date('2026-01-01T03:00:00Z');

test('authorized report separates day/night demand and all-hour point samples, never asserts regional shortage', {timeout:60000},async()=>{
  const t=await setup();
  try{
    const admin=await t.login('+79990000001');
    const client=await t.login('+79996663701');
    const add=async(night:boolean,reason:string)=>{
      const o=await t.db.one<{id:string}>(`insert into orders(client_id,created_by,service,status,location_region,zone_id,night,created_at)
        values($1,$1,'electric','no_performer','spb','spb',$2,$3) returning id`,[client.id,night,from]);
      await t.db.query("insert into order_events(order_id,type,data) values($1,'no_performer',$2)",[o!.id,{absenceReason:reason}]);
    };
    await add(false,'not_connected');await add(false,'temporarily_unavailable');await add(true,'no_response');
    const hash=supplyScopeHash(scope);
    for(const [offset,count] of [[0,0],[1,3]]){
      const at=new Date(+from+offset*3600000);
      await t.db.query(`insert into regional_point_supply_history(scope_hash,bucket_start,cadence_seconds,observed_at,coverage,nearby_count,unknown_position_count,outside_radius_count)
        values($1,$2,3600,$2,'partial',$3,0,0)`,[hash,at,count]);
    }
    await assert.rejects(readRegionalDemandAdminReport(t.db,client.id,scope,from,until,policy,'production'));
    const r=await readRegionalDemandAdminReport(t.db,admin.id,scope,from,until,policy,'production');
    assert.equal(r.demand.day.counts?.total,2);
    assert.equal(r.demand.night.counts?.absence.no_response,1);
    assert.deepEqual(r.review.day,{state:'review_recorded_absences',recordedAbsences:2});
    assert.deepEqual(r.review.night,{state:'below_review_threshold',recordedAbsences:0});
    assert.equal(r.supply.scope,'fixed_point_all_hours');
    assert.equal(r.supply.history?.missingBuckets,1);
    assert.deepEqual(r.review.pointHistory,{state:'review_zero_point_samples',incomplete:true});
    assert.equal(r.review.regionalAdequacy,'not_assessed');
    assert.equal(r.review.regionalShortage,'not_confirmed');
    assert.ok(!JSON.stringify(r).includes(client.id));
    assert.throws(()=>buildRegionalReviewFlags(r.demand.day,r.demand.night,r.supply.history,{...policy,minRecordedAbsences:0}));
    await t.db.query("update users set deleted_at=now() where id=$1",[admin.id]);
    await assert.rejects(readRegionalDemandAdminReport(t.db,admin.id,scope,from,until,policy,'production'),(e:any)=>e.status===403);
    await t.db.query("update users set deleted_at=null where id=$1",[admin.id]);
    assert.equal((await readRegionalDemandAdminReport(t.db,admin.id,scope,from,until,policy,'production')).coverage,'partial');
    await t.db.query("update users set admin_preview_until=now()+interval '1 day' where id=$1",[admin.id]);
    await assert.rejects(readRegionalDemandAdminReport(t.db,admin.id,scope,from,until,policy,'production'));
  }finally{await t.close();}
});
test('sandbox or unknown provenance never queries database',async()=>{
  const db={tx:async()=>{throw new Error('Unexpected DB access')}} as unknown as Db;
  await assert.rejects(readRegionalDemandAdminReport(db,'unused',scope,from,until,policy,'sandbox'),(e:any)=>e.status===403);
  await assert.rejects(readRegionalDemandAdminReport(db,'unused',scope,from,until,policy,'unknown'),(e:any)=>e.status===403);
});
