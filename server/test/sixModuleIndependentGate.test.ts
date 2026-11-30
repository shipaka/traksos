import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {setup,ok} from './helpers.ts';

const id='00000000-0000-4000-8000-000000000001';
const fleetPaths=['/api/vehicles/'+id+'/maintenance-passport/capability',
  '/api/fleet/cost-comparison/capability','/api/insurance/group-capability'];
const servicePaths=['/api/orders/'+id+'/parts-recommendation',
  '/api/orders/'+id+'/tow-handoff-binding/client',
  '/api/sto-repair-revisions/'+id+'/customer/current'];
const paths=[...fleetPaths,...servicePaths];

test('six staged modules do not register routes in default runtime',{timeout:60000},async()=>{
  const t=await setup();
  try{
    const owner=await t.login('+79996542401','client');
    for(const path of paths)assert.equal((await t.api('GET',path,undefined,owner.token)).status,404,path);
  }finally{await t.close();}
});

test('service opt-ins register only their routes, all requiring authentication',{timeout:60000},async()=>{
  const t=await setup({orderPartsRecommendationsEnabled:true,towServiceHandoffEnabled:true,stoRepairRevisionsEnabled:true});
  try{
    const owner=await t.login('+79996542402','client');
    for(const path of fleetPaths)assert.equal((await t.api('GET',path,undefined,owner.token)).status,404,path);
    for(const path of servicePaths)assert.equal((await t.api('GET',path)).status,401,path);
  }finally{await t.close();}
});

test('all six modules register together without relaxing authentication or historical group ownership',{timeout:60000},async()=>{
  const t=await setup({vehicleMaintenancePassportEnabled:true,fleetCostComparisonEnabled:true,
    insuranceGroupPolicy:{maxVehicles:2},orderPartsRecommendationsEnabled:true,
    towServiceHandoffEnabled:true,stoRepairRevisionsEnabled:true});
  try{
    for(const path of paths)assert.equal((await t.api('GET',path)).status,401,path);
    const owner=await t.login('+79996542403','client'),other=await t.login('+79996542404','client');
    const car=ok(await t.api('POST','/api/vehicles',{brand:'DAF',model:'XF'},owner.token));
    const group=ok(await t.api('POST','/api/insurance/groups',{retryKey:randomUUID(),vehicleIds:[car.id]},owner.token));
    const url='/api/insurance/groups/'+group.id;
    assert.equal((await t.api('GET',url,undefined,other.token)).status,404);
    assert.deepEqual(ok(await t.api('GET','/api/vehicles/'+car.id+'/maintenance-passport/capability',undefined,owner.token)),{enabled:true});
    await t.db.query('update vehicles set owner_id=$2 where id=$1',[car.id,other.id]);
    assert.deepEqual(ok(await t.api('GET',url,undefined,owner.token)).items,[{position:1,state:'unavailable'}]);
    assert.equal((await t.api('GET',url,undefined,other.token)).status,404);
  }finally{await t.close();}
});
