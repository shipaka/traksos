import test from 'node:test';
import assert from 'node:assert/strict';
import {fleetMaintenanceNoticeRoute,fleetMaintenanceNoticeVehicle} from '../../web/src/screens/fleetMaintenanceNoticeRoute.ts';
const id='c95283a1-853a-49fe-a224-5035b27cf934';
const other='d95283a1-853a-49fe-a224-5035b27cf934';

test('maintenance notice opens only an exact vehicle for an owner',()=>{
  assert.deepEqual(fleetMaintenanceNoticeRoute(id,['client'],null),{path:'fleet/'+id});
  for(const roles of [[],['driver'],['client','driver'],['master'],['admin']])
    assert.ok(fleetMaintenanceNoticeRoute(id,roles).unavailable);
  assert.ok(fleetMaintenanceNoticeRoute(id,['client'],'employer').unavailable);
  for(const bad of [null,undefined,'','А123БВ','../garage','%2F',id+'/other',1])
    assert.ok(fleetMaintenanceNoticeRoute(bad,['client']).unavailable);
});

test('vehicle target must be present in current authorized fleet list',()=>{
  assert.equal(fleetMaintenanceNoticeVehicle(id,[{id:other},{id}]),id);
  for(const cars of [null,undefined,[],[{id:other}],[null,1],{id}])
    assert.equal(fleetMaintenanceNoticeVehicle(id,cars),null);
  assert.equal(fleetMaintenanceNoticeVehicle('../garage',[{id:'../garage'}]),null);
});
