import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {setup,ok} from './helpers.ts';

const cost='/api/fleet/cost-comparison/capability',insurance='/api/insurance/group-capability';
test('insurance opt-in does not enable fleet cost or passport routes',{timeout:60000},async()=>{
  const t=await setup({insuranceGroupPolicy:{maxVehicles:2}});
  try{
    const owner=await t.login('+79996542391','client');
    const v=ok(await t.api('POST','/api/vehicles',{brand:'DAF',model:'XF'},owner.token));
    assert.deepEqual(ok(await t.api('GET',insurance,undefined,owner.token)),{enabled:true,maxVehicles:2});
    assert.equal((await t.api('GET',cost,undefined,owner.token)).status,404);
    assert.equal((await t.api('GET','/api/vehicles/'+v.id+'/maintenance-passport/capability',undefined,owner.token)).status,404);
  }finally{await t.close();}
});

test('three optional fleet modules coexist without sharing historical payer authority',{timeout:90000},async()=>{
  const t=await setup({insuranceGroupPolicy:{maxVehicles:2},vehicleMaintenancePassportEnabled:true,fleetCostComparisonEnabled:true});
  try{
    const a=await t.login('+79996542392','client'),b=await t.login('+79996542393','client');
    const v=ok(await t.api('POST','/api/vehicles',{brand:'DAF',model:'XF'},a.token));
    const passport='/api/vehicles/'+v.id+'/maintenance-passport/capability';
    const group=ok(await t.api('POST','/api/insurance/groups',{retryKey:randomUUID(),vehicleIds:[v.id]},a.token));
    const path='/api/insurance/groups/'+group.id;
    assert.deepEqual(ok(await t.api('GET',cost,undefined,a.token)),{enabled:true});
    assert.deepEqual(ok(await t.api('GET',passport,undefined,a.token)),{enabled:true});
    assert.deepEqual(ok(await t.api('GET',path,undefined,a.token)).retryVehicleIds,[v.id]);
    assert.equal((await t.api('GET',path,undefined,b.token)).status,404);
    await t.db.query('update vehicles set owner_id=$2 where id=$1',[v.id,b.id]);
    assert.deepEqual(ok(await t.api('GET',cost,undefined,a.token)),{enabled:false});
    assert.deepEqual(ok(await t.api('GET',passport,undefined,a.token)),{enabled:false});
    assert.deepEqual(ok(await t.api('GET',path,undefined,a.token)).items,[{position:1,state:'unavailable'}]);
    assert.deepEqual(ok(await t.api('GET',cost,undefined,b.token)),{enabled:true});
    assert.deepEqual(ok(await t.api('GET',passport,undefined,b.token)),{enabled:true});
    assert.equal((await t.api('GET',path,undefined,b.token)).status,404);
  }finally{await t.close();}
});
