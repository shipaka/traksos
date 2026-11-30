import {test} from 'node:test';
import assert from 'node:assert/strict';
import {setup} from './helpers.ts';
import {captureFixedSupply,summarizeFixedSupply,supplyScopeHash,type FixedSupplyScope} from '../src/services/regionalPointSupplyHistory.ts';

const scope:FixedSupplyScope={pointId:'spb-reference-01',region:'spb',zone:'spb',cadenceSeconds:3600,
  point:{service:'electric',lat:59.934,lng:30.315,brand:'DAF',groupTrip:false},
  policy:{radiusKm:30,maxLocationAgeMs:600000,cashDebtLimit:300000}};
test('fixed scope fingerprint isolates service, reference point and changed observation policy',()=>{
  assert.equal(supplyScopeHash(scope),supplyScopeHash({...scope,policy:{...scope.policy}}));
  for(const changed of [{...scope,pointId:'spb-reference-02'},
    {...scope,point:{...scope.point,service:'diag' as const}},
    {...scope,policy:{...scope.policy,radiusKm:40}},
    {...scope,cadenceSeconds:600 as const}]){
    assert.notEqual(supplyScopeHash(scope),supplyScopeHash(changed));
  }
  assert.throws(()=>supplyScopeHash({...scope,zone:'gat'}));
});
test('aggregate history replays one bucket, separates gaps and unavailable from zero and isolates policy', {timeout:60000},async()=>{
  const t=await setup();
  try{
    assert.equal(await captureFixedSupply(t.db,scope,'sandbox'),null);
    const results=await Promise.all([captureFixedSupply(t.db,scope,'production'),captureFixedSupply(t.db,scope,'production')]);
    assert.ok(results[0]&&results[1]);
    const first=+new Date(results[0].observation.bucket_start),second=+new Date(results[1].observation.bucket_start);
    const bucket=new Date(Math.min(first,second));
    // Two invocations that happen to straddle a real hour belong to different buckets.
    if(first===second){
      assert.equal(results.filter(x=>x?.replayed).length,1);
      assert.deepEqual(results[0].observation,results[1].observation);
    }
    const step=3600000, earlier=new Date(+bucket-2*step), missing=new Date(+bucket-step);
    const hash=supplyScopeHash(scope);
    await t.db.query(`insert into regional_point_supply_history(scope_hash,bucket_start,cadence_seconds,observed_at,coverage)
      values($1,$2,3600,$2,'unavailable')`,[hash,earlier]);
    const summary=await summarizeFixedSupply(t.db,scope,earlier,new Date(+bucket+step),'production');
    assert.ok(summary);
    assert.equal(summary.expectedBuckets,3);
    assert.equal(summary.observedBuckets,1);
    assert.equal(summary.unavailableBuckets,1);
    assert.equal(summary.missingBuckets,1);
    assert.equal(summary.zeroNearbyBuckets,1);
    assert.equal(summary.minNearby,0);assert.equal(summary.maxNearby,0);assert.equal(summary.meanNearby,0);
    const changed={...scope,policy:{...scope.policy,radiusKm:40}};
    const empty=await summarizeFixedSupply(t.db,changed,earlier,new Date(+bucket+step),'production');
    assert.equal(empty?.missingBuckets,3);assert.equal(empty?.meanNearby,null);
    assert.equal(await summarizeFixedSupply(t.db,scope,earlier,bucket,'unknown'),null);
    await assert.rejects(summarizeFixedSupply(t.db,scope,new Date(+missing+1),bucket,'production'));
    await assert.rejects(t.db.query(`insert into regional_point_supply_history(scope_hash,bucket_start,cadence_seconds,observed_at,coverage,nearby_count)
      values($1,$2,3600,$2,'unavailable',0)`,[hash,missing]));
  }finally{await t.close();}
});
