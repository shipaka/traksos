import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Router,type Ctx} from '../src/http/router.ts';
import {registerRegionalDemandRoutes} from '../src/http/regionalDemandRoutes.ts';
import {createRegionalDemandScopeRegistry} from '../src/services/regionalDemandScopeRegistry.ts';
import {setup} from './helpers.ts';
import type {Db} from '../src/db/index.ts';

const config={scopeId:'spb-electric',pointId:'spb-reference',region:'spb',zone:'spb',cadenceSeconds:3600,
  point:{service:'electric',lat:59.934,lng:30.315,brand:null,groupTrip:false,cargo:null},
  policy:{radiusKm:30,maxLocationAgeMs:600000,cashDebtLimit:300000},
  review:{minRecordedAbsences:2,minObservedBuckets:2,minZeroNearbyBuckets:1}};
const base='/api/admin/regional-demand/scopes';
const valid='from=2026-01-01T00:00:00Z&until=2026-01-01T03:00:00.000Z';
const admin=(id:string)=>({id,status:'active',roles:['admin']});
async function invoke(router:Router,path:string,query:string,user:unknown){
  const match=router.match('GET',path);
  assert.ok(match);
  assert.deepEqual(match.route.auth,['admin']);
  const ctx={params:match.params,query:new URLSearchParams(query),user} as unknown as Ctx;
  return match.route.handler(ctx);
}
const hasStatus=(status:number)=>(e:unknown)=>(e as {status?:number}).status===status;

test('regional routes reject guest, nonadmin, extra or duplicate query and invalid UTC dates before DB access',async()=>{
  const db={one:async()=>{throw new Error('unexpected DB query')}} as unknown as Db;
  const router=new Router();
  registerRegionalDemandRoutes(router,createRegionalDemandScopeRegistry(db,true,'production',[config]));
  const path=base+'/spb-electric/report';
  await assert.rejects(invoke(router,base,'',null),hasStatus(403));
  await assert.rejects(invoke(router,path,valid,{id:'client',status:'active',roles:['client']}),hasStatus(403));
  await assert.rejects(invoke(router,base,'radiusKm=99',admin('a')),hasStatus(400));
  for(const query of ['',valid+'&from=2026-01-01T00:00:00Z',valid+'&radiusKm=99',
    valid.replace('2026-01-01T00:00:00Z','2026-02-30T00:00:00Z'),
    valid.replace('2026-01-01T00:00:00Z','2026-01-01T00:00:00%2B03:00'),
    valid.replace('2026-01-01T03:00:00.000Z','2026-02-02T03:00:00Z'),
    valid.replace('2026-01-01T03:00:00.000Z','2025-12-31T00:00:00Z')])
    await assert.rejects(invoke(router,path,query,admin('a')),hasStatus(400));
  const disabled=new Router();
  registerRegionalDemandRoutes(disabled,createRegionalDemandScopeRegistry(db,false,'production',null));
  await assert.rejects(invoke(disabled,path,valid,admin('a')),hasStatus(403));
  assert.equal(router.match('POST',path),null);
});

test('regional report route retains live ACL, scope, cadence and incomplete data semantics',{timeout:60000},async()=>{
  const t=await setup();
  try{
    const a=await t.login('+79990000001'),c=await t.login('+79996663711');
    const router=new Router();
    registerRegionalDemandRoutes(router,createRegionalDemandScopeRegistry(t.db,true,'production',[config]));
    const path=base+'/spb-electric/report';
    await assert.rejects(invoke(router,base,'',admin(c.id)),hasStatus(403));
    const list=await invoke(router,base,'',admin(a.id));
    assert.equal((list as any).scopes[0].scopeId,config.scopeId);
    await assert.rejects(invoke(router,base+'/missing/report',valid,admin(a.id)),hasStatus(404));
    await assert.rejects(invoke(router,path,valid.replace('00:00:00Z','00:01:00Z'),admin(a.id)),hasStatus(400));
    const report=await invoke(router,path,valid,admin(a.id)) as any;
    assert.equal(report.coverage,'partial');
    assert.equal(report.review.regionalShortage,'not_confirmed');
    assert.equal(report.supply.history.missingBuckets,3);
    await t.db.query("update users set admin_preview_until=now()+interval '1 day' where id=$1",[a.id]);
    await assert.rejects(invoke(router,path,valid,admin(a.id)),hasStatus(403));
  }finally{await t.close();}
});
