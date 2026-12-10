import test from 'node:test';
import assert from 'node:assert/strict';
import {vehicleDraft,vehicleDelta,vehicleConflicts,sameFleetSettings,fleetSettingsDirty,checkedOrderPricing} from '../../web/src/screens/fleetGarageQa20261210.ts';
test('only intentionally edited vehicle fields are patched; changed same field is flagged',()=>{
 const base=vehicleDraft({vin:'',engine:'D11',configuration_notes:'old'});
 const delta=vehicleDelta(base,{...base,engine:'D13'});
 assert.deepEqual(delta,{engine:'D13'});
 assert.deepEqual(vehicleConflicts(base,vehicleDraft({engine:'D11',configuration_notes:'new'}),delta),[]);
 assert.deepEqual(vehicleConflicts(base,vehicleDraft({engine:'D16'}),delta),['engine']);
 assert.deepEqual(vehicleDelta(base,{...base,configurationNotes:''}),{configurationNotes:null});
});
test('fleet settings compare permission values independent of key order and preserve dirty limits',()=>{
 const base={mode:'limit',perOrder:600000,perMonth:null,allow:{repair:true,tow:false}};
 assert.equal(sameFleetSettings(base,{...base,allow:{tow:false,repair:true}}),true);
 assert.equal(fleetSettingsDirty(base,base,{perOrder:'6000',perMonth:''}),false);
 assert.equal(fleetSettingsDirty(base,base,{perOrder:'oops',perMonth:''}),true);
 assert.equal(sameFleetSettings(base,{...base,perOrder:1500000}),false);
});
test('incomplete tariff cannot supply a call-out price or malformed zones',()=>{
 const good={tiers:{eco:{callOut:0},comfort:{callOut:100},pro:{callOut:200}},zones:[]};
 assert.equal(checkedOrderPricing(good),good);
 assert.throws(()=>checkedOrderPricing({tiers:{eco:{callOut:10}}}),/Тариф/);
 assert.throws(()=>checkedOrderPricing({...good,zones:[null]}),/Тариф/);
 assert.throws(()=>checkedOrderPricing({...good,tiers:{...good.tiers,pro:{callOut:-1}}}),/Тариф/);
});
