import {test} from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import type {AddressInfo} from 'node:net';
import type {Db} from '../src/db/index.ts';
import {createRegionalDemandRuntime,createRegionalDemandHostCapture} from '../src/services/regionalDemandRuntime.ts';
import {setup} from './helpers.ts';

const scope={scopeId:'spb-electric',pointId:'spb-reference',region:'spb',zone:'spb',cadenceSeconds:3600,
  point:{service:'electric',lat:59.934,lng:30.315,brand:null,groupTrip:false,cargo:null},
  policy:{radiusKm:30,maxLocationAgeMs:600000,cashDebtLimit:300000},
  review:{minRecordedAbsences:2,minObservedBuckets:2,minZeroNearbyBuckets:1}};
const options={production:true,sandbox:false,enabled:'true',scopesJson:JSON.stringify([scope])};
const base='/api/admin/regional-demand/scopes';

test('runtime requires explicit production configuration, disables invalid or sandbox inputs without DB access',()=>{
  const db={one:()=>{throw Error('unexpected DB read')}} as unknown as Db;
  for(const patch of [{enabled:undefined},{enabled:'1'},{enabled:'false'},{production:false},{sandbox:true}]){
    const result=createRegionalDemandRuntime(db,{...options,...patch});
    assert.equal(result.status,'disabled');assert.equal(result.registry,undefined);
  }
  for(const scopesJson of [undefined,'','{secret-malformed','[]',JSON.stringify([scope,scope]),' '.repeat(65537)]){
    const result=createRegionalDemandRuntime(db,{...options,scopesJson});
    assert.equal(result.status,'invalid_configuration');assert.equal(result.registry,undefined);
  }
  assert.equal(createRegionalDemandRuntime(db,options).status,'enabled');
});

test('real HTTP registration is absent by default and injected fixture permits only live permanent admins',{timeout:60000},async()=>{
  const t=await setup();
  let server:http.Server|undefined;
  try{
    const admin=await t.login('+79990000001'),client=await t.login('+79996663711');
    assert.equal((await t.api('GET',base,undefined,admin.token)).status,404);
    // Synthetic explicit production registry on disposable test DB only.
    // The executable entry point will never enable this on sandbox/nonproduction.
    const runtime=createRegionalDemandRuntime(t.db,options);
    assert.equal(runtime.status,'enabled');
    const {createApp}=await import('../src/app.ts');
    const app=createApp({db:t.db,sms:t.sms,push:t.push,payments:t.payments,now:t.clock.now,regionalDemand:runtime.registry});
    server=http.createServer((req,res)=>void app.handle(req,res));
    await new Promise<void>(resolve=>server!.listen(0,'127.0.0.1',resolve));
    const origin='http://127.0.0.1:'+(server.address() as AddressInfo).port;
    const get=async(path:string,token?:string)=>{
      const r=await fetch(origin+path,{headers:token?{authorization:'Bearer '+token}:{}});
      return {status:r.status,body:await r.json(),cache:r.headers.get('cache-control')};
    };
    const path=base+'/spb-electric/report?from=2026-01-01T00:00:00Z&until=2026-01-01T03:00:00Z';
    assert.equal((await get(base)).status,401);
    assert.equal((await get(base,client.token)).status,403);
    const list=await get(base,admin.token);
    assert.equal(list.status,200);assert.equal(list.cache,'no-store');
    assert.equal(list.body.scopes[0].scopeId,scope.scopeId);
    assert.ok(!('lat' in list.body.scopes[0]));
    const report=await get(path,admin.token);
    assert.equal(report.status,200);assert.equal(report.body.review.regionalShortage,'not_confirmed');
    assert.equal(report.body.supply.history.missingBuckets,3);
    assert.equal((await get(path+'&radiusKm=999',admin.token)).status,400);
    await t.db.query("update users set admin_preview_until=now()+interval '1 day' where id=$1",[admin.id]);
    assert.equal((await get(path,admin.token)).status,403);
  }finally{
    if(server)await new Promise<void>(resolve=>server!.close(()=>resolve()));
    await t.close();
  }
});

test('capture host has an independent explicit switch and canonical interval; invalid config preserves reports',async()=>{
  const pg={driver:'pg',tx:()=>{throw Error('unexpected DB transaction')}} as unknown as Db;
  const mini={...pg,driver:'mini'} as Db;
  const demand=createRegionalDemandRuntime(pg,options);
  assert.equal(demand.status,'enabled');
  for(const enabled of [undefined,'false','1','TRUE']){
    const result=createRegionalDemandHostCapture(pg,demand,{enabled,intervalMs:'1000'});
    assert.equal(result.status,'disabled');assert.equal(result.runtime,undefined);
  }
  for(const intervalMs of [undefined,'',' 1000','1000 ','01000','1e3','1000.0','999','3600001','9999999','1000\n']){
    const result=createRegionalDemandHostCapture(pg,demand,{enabled:'true',intervalMs});
    assert.equal(result.status,'invalid_configuration');assert.equal(result.runtime,undefined);
    assert.equal(demand.status,'enabled');assert.ok(demand.registry);
  }
  const opts={enabled:'true',intervalMs:'1000'};
  assert.equal(createRegionalDemandHostCapture(mini,demand,opts).status,'disabled');
  for(const patch of [{production:false},{sandbox:true},{enabled:undefined},{scopesJson:'[]'}]){
    assert.equal(createRegionalDemandHostCapture(pg,createRegionalDemandRuntime(pg,{...options,...patch}),opts).status,'disabled');
  }
  for(const intervalMs of ['1000','3600000']){
    const result=createRegionalDemandHostCapture(pg,demand,{enabled:'true',intervalMs});
    assert.equal(result.status,'enabled');
    assert.equal(result.runtime?.state(),'idle');
    await result.runtime?.stop(); // no database access before explicit start
    assert.equal(result.runtime?.start(),false);
  }
});
