import {test} from 'node:test';
import assert from 'node:assert/strict';
import type {Db} from '../src/db/index.ts';
import {createRegionalDemandScopeRegistry} from '../src/services/regionalDemandScopeRegistry.ts';
import {captureCurrentSupplyIfMissing,supplyScopeHash} from '../src/services/regionalPointSupplyHistory.ts';
import {setup} from './helpers.ts';

const first={scopeId:'capture-a',pointId:'reference-a',region:'spb' as const,zone:'spb',cadenceSeconds:3600 as const,
  point:{service:'electric' as const,lat:59.934,lng:30.315,brand:null,groupTrip:false,cargo:null},
  policy:{radiusKm:30,maxLocationAgeMs:600000,cashDebtLimit:300000},
  review:{minRecordedAbsences:2,minObservedBuckets:2,minZeroNearbyBuckets:1}};
const second={...first,scopeId:'capture-b',pointId:'reference-b'};
const hash=supplyScopeHash(first),other=supplyScopeHash(second);

test('disabled capture does not touch the database',async()=>{
  const db={tx:async()=>{throw Error('unexpected DB transaction')}} as unknown as Db;
  for(const registry of [createRegionalDemandScopeRegistry(db,false,'production',null),
    createRegionalDemandScopeRegistry(db,true,'sandbox',[first]),
    createRegionalDemandScopeRegistry(db,true,'unknown',[first])]){
    assert.deepEqual(await registry.captureTick(),{status:'disabled',scopes:[]});
  }
  assert.equal(await captureCurrentSupplyIfMissing(db,first,'sandbox'),'disabled');
});

test('capture tick is single flight, isolates failing scopes, and cooperates across DB sessions',{timeout:60000},async()=>{
  const t=await setup();
  try{
    const registry=createRegionalDemandScopeRegistry(t.db,true,'production',[first,second]);
    // Only synthetic disposable DB: reject one scope's insert.
    await t.db.query(`alter table regional_point_supply_history add constraint test_capture_a_fault check(scope_hash <> '${hash}')`);
    const pending=registry.captureTick();
    assert.deepEqual(await registry.captureTick(),{status:'busy',scopes:[]});
    assert.deepEqual(await pending,{status:'completed',scopes:[
      {scopeId:first.scopeId,status:'failed'},{scopeId:second.scopeId,status:'captured'}]});
    assert.equal((await t.db.one<{n:number}>('select count(*)::int n from regional_point_supply_history where scope_hash=$1',[hash]))?.n,0);
    await t.db.query('alter table regional_point_supply_history drop constraint test_capture_a_fault');
    // Hold the same cooperative lock on another pool connection.
    await t.db.tx(async q=>{
      await q.query("select pg_advisory_xact_lock(hashtextextended($1,0))",['regional-supply:'+hash]);
      const result=await registry.captureTick();
      assert.equal(result.scopes[0]?.status,'busy');
      assert.ok(['already_observed','captured'].includes(result.scopes[1]?.status??''));
    });
    const recovery=await registry.captureTick();
    assert.equal(recovery.scopes[0]?.status,'captured');
    const repeat=await registry.captureTick();
    // A real UTC hour boundary may occur between ticks, so do not insist on
    // replay across distinct buckets. Assert persistence per actual DB bucket.
    assert.ok(repeat.scopes.every(s=>['already_observed','captured'].includes(s.status)));
    const rows=await t.db.query<{scope_hash:string;bucket_start:Date;observed_at:Date;nearby_count:number}>(
      'select scope_hash,bucket_start,observed_at,nearby_count from regional_point_supply_history where scope_hash=any($1::text[])',
      [[hash,other]]);
    assert.ok(rows.some(r=>r.scope_hash===hash)&&rows.some(r=>r.scope_hash===other));
    assert.equal(new Set(rows.map(r=>r.scope_hash+':'+new Date(r.bucket_start).toISOString())).size,rows.length);
    for(const row of rows){
      assert.equal(+new Date(row.bucket_start),Math.floor(+new Date(row.observed_at)/3600000)*3600000);
      assert.equal(row.nearby_count,0);
    }
    // Internal status only: no coordinates, identities, error text or counts.
    assert.deepEqual(Object.keys(recovery.scopes[0]!).sort(),['scopeId','status']);
  }finally{await t.close();}
});
