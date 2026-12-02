import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createRegionalDemandScopeRegistry} from '../src/services/regionalDemandScopeRegistry.ts';
import type {Db} from '../src/db/index.ts';
import {setup} from './helpers.ts';

const config={scopeId:'spb-electric',pointId:'spb-reference',region:'spb',zone:'spb',cadenceSeconds:3600,
  point:{service:'electric',lat:59.934,lng:30.315,brand:null,groupTrip:false,cargo:null},
  policy:{radiusKm:30,maxLocationAgeMs:600000,cashDebtLimit:300000},
  review:{minRecordedAbsences:2,minObservedBuckets:2,minZeroNearbyBuckets:1}};
const from=new Date('2026-01-01T00:00:00Z'),until=new Date('2026-01-01T03:00:00Z');
test('configuration is explicit, strict, geographically consistent and bounded',async()=>{
  const db={one:async()=>{throw new Error('unexpected DB query')}} as unknown as Db;
  for(const invalid of [[],[config,config],[{...config,unexpected:true}],
    [{...config,point:{...config.point,lat:55.75,lng:37.62}}],
    [{...config,review:{...config.review,minZeroNearbyBuckets:3}}],
    [{...config,policy:{...config.policy,radiusKm:0}}],
    [config,{...config,scopeId:'other'}]]){
    assert.throws(()=>createRegionalDemandScopeRegistry(db,true,'production',invalid));
  }
  for(const registry of [createRegionalDemandScopeRegistry(db,false,'production',null),
    createRegionalDemandScopeRegistry(db,true,'sandbox',[config]),
    createRegionalDemandScopeRegistry(db,true,'unknown',[config])]){
    await assert.rejects(registry.list('unused'),(e:any)=>e.status===403);
    await assert.rejects(registry.read('unused',config.scopeId,from,until),(e:any)=>e.status===403);
  }
});
test('configured report lookup is admin-only and external mutation cannot alter fixed policy', {timeout:60000},async()=>{
  const t=await setup();
  try{
    const admin=await t.login('+79990000001'),client=await t.login('+79996663711');
    const input=structuredClone(config);
    const registry=createRegionalDemandScopeRegistry(t.db,true,'production',[input]);
    input.policy.radiusKm=99;
    input.review.minRecordedAbsences=99;
    await assert.rejects(registry.list(client.id),(e:any)=>e.status===403);
    const [item]=await registry.list(admin.id);
    assert.equal(item.radiusKm,30);
    assert.equal(item.review.minRecordedAbsences,2);
    assert.ok(!('lat' in item));
    item.review.minRecordedAbsences=999;
    await assert.rejects(registry.read(admin.id,'missing',from,until),(e:any)=>e.status===404);
    const report=await registry.read(admin.id,config.scopeId,from,until);
    assert.equal(report.configuration.review.minRecordedAbsences,2);
    assert.equal(report.coverage,'partial');
    assert.equal(report.supply.history?.missingBuckets,3);
    // An otherwise active admin with a deletion marker must not read analytics.
    await t.db.query("update users set deleted_at=now() where id=$1",[admin.id]);
    await assert.rejects(registry.list(admin.id),(e:any)=>e.status===403);
    await assert.rejects(registry.read(admin.id,config.scopeId,from,until),(e:any)=>e.status===403);
    await t.db.query("update users set deleted_at=null where id=$1",[admin.id]);
    assert.equal((await registry.list(admin.id)).length,1);
    assert.equal((await registry.read(admin.id,config.scopeId,from,until)).coverage,'partial');
    await t.db.query("update users set admin_preview_until=now()+interval '1 day' where id=$1",[admin.id]);
    await assert.rejects(registry.list(admin.id),(e:any)=>e.status===403);
    await assert.rejects(registry.read(admin.id,config.scopeId,from,until),(e:any)=>e.status===403);
  }finally{await t.close();}
});
