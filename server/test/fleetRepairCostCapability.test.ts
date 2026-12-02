import assert from 'node:assert/strict';
import test from 'node:test';
import {Router,type AuthUser} from '../src/http/router.ts';
import type {Db,Queryable} from '../src/db/index.ts';
import {FleetRepairCostCapability} from '../src/services/fleetRepairCostCapability.ts';
import {registerFleetRepairCostCabinetRoutes,FLEET_REPAIR_COST_CAPABILITY_PATH,FLEET_REPAIR_COST_PATH} from '../src/http/fleetRepairCostRoutes.ts';
import {decodeRepairCostCapability} from '../../web/src/screens/fleetRepairCostView.ts';

const org='11111111-1111-4111-8111-111111111111';
const actor:AuthUser={id:org,phone:'',name:null,roles:['client'],status:'active',owner_id:null};
const option={cohortKey:'approved',label:'Тормоза — тягачи',workScopeId:'brakes',vehicleClassId:'truck',minimumSample:3};
const snapshot=()=>({organizationId:org,accessRevision:'r1',options:[option]});
function database(owner=true){
  const q:Queryable={async query<T>(){return [] as T[];},async one<T>(){return (owner?{id:org}:null) as T|null;}};
  const db:Db={...q,driver:'pg',async tx<T>(fn:(q:Queryable)=>Promise<T>){return fn(q);},
    async exec(){throw Error('unexpected write');},async close(){}};
  return db;
}
test('live capability returns only verified cohort metadata',async()=>{
  let reads=0;
  const service=new FleetRepairCostCapability(database(),async()=>{reads++;return snapshot();});
  const result=await service.read(actor);
  assert.equal(reads,2);
  assert.deepEqual(result,{enabled:true,...snapshot()});
  assert.deepEqual(decodeRepairCostCapability(result,org),{accessRevision:'r1',options:[option]});
});
test('revocation, changed revision or malformed options fail closed',async()=>{
  let reads=0;
  const service=new FleetRepairCostCapability(database(),async()=>({...snapshot(),accessRevision:++reads===1?'r1':'r2'}));
  await assert.rejects(service.read(actor),/repair_cost_capability_changed/);
  const missing=new FleetRepairCostCapability(database(false),async()=>{throw Error('must not read source');});
  await assert.rejects(missing.read(actor),/Нет доступа/);
  const duplicate=new FleetRepairCostCapability(database(),async()=>({...snapshot(),options:[option,option]}));
  await assert.rejects(duplicate.read(actor),/Нет доступа/);
  await assert.rejects(service.read({...actor,roles:['client','driver']}),/Нет доступа/);
});
test('empty authorized cohort list leaves panel hidden',async()=>{
  const service=new FleetRepairCostCapability(database(),async()=>({...snapshot(),options:[]}));
  const result=await service.read(actor);
  assert.equal(result.enabled,false);
  assert.equal(decodeRepairCostCapability(result,org),null);
});
test('browser rejects foreign, duplicate, malformed and disabled capabilities',()=>{
  const raw={enabled:true,...snapshot()};
  for(const item of [{...raw,organizationId:'foreign'},{...raw,options:[option,option]},
    {...raw,options:[{...option,minimumSample:0}]},{...raw,enabled:false},{...raw,accessRevision:''}])
    assert.equal(decodeRepairCostCapability(item,org),null);
});
test('cabinet composition is disabled unless all server dependencies exist',()=>{
  const r=new Router(),db=database();
  const deps={enabled:true,authority:async()=>null,source:async()=>null,
    capabilitySource:async()=>snapshot(),budget:async()=>{}};
  assert.equal(registerFleetRepairCostCabinetRoutes(r,db,{...deps,enabled:false}),false);
  assert.equal(registerFleetRepairCostCabinetRoutes(r,db),false);
  assert.equal(r.match('GET',FLEET_REPAIR_COST_CAPABILITY_PATH),null);
  assert.equal(r.match('POST',FLEET_REPAIR_COST_PATH),null);
  assert.equal(registerFleetRepairCostCabinetRoutes(r,db,deps),true);
  assert.ok(r.match('GET',FLEET_REPAIR_COST_CAPABILITY_PATH));
  assert.ok(r.match('POST',FLEET_REPAIR_COST_PATH));
});
