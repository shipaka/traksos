import test from 'node:test';
import assert from 'node:assert/strict';
import {buildSyntheticVehicle} from '../src/services/seedSyntheticTechnicalFleet.ts';
import {syntheticTaskScopeAllowed} from '../src/services/syntheticTechnicalFixture.ts';
import {projectComponentServicePlan} from '../src/domain/fleetComponentServicePlan.ts';
import {decodeServiceRegistry} from '../src/services/componentServiceRegistry.ts';
import {projectFleetInternalRepair} from '../src/domain/fleetInternalRepair.ts';
import type {SyntheticFleet} from '../src/services/seedSyntheticTechnicalFleet.ts';
const id=(n:number)=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const now=Date.parse('2026-12-01T10:00:00Z');
test('synthetic physical events and root policy project canonical dates',()=>{
  const v=buildSyntheticVehicle(id(1),id(2),id(3),0,now),s={organizationId:v.scope.organizationId,vehicleId:v.scope.vehicleId};
  const r=decodeServiceRegistry(s,v.events,[v.revision],now);
  const p=projectComponentServicePlan({scope:s,events:v.events,asOfMs:now,policies:r.policies,cycles:r.cycles,odometer:null,maxReadingAgeMs:86400000});
  assert.equal(p.items[0].status,'overdue');assert.equal(p.items[0].usedKm,null);
  assert.equal(p.items[0].policyRevisionId,v.scope.policyRevisionId);
});
test('confirmed historical repair and planned repair remain distinct',()=>{
  for(const n of [0,1]){
    const v=buildSyntheticVehicle(id(1),id(2),id(3),n,now);
    const r=projectFleetInternalRepair({organizationId:id(1),vehicleId:v.scope.vehicleId,repairId:v.repairId},v.repairEvents,now);
    assert.equal(r.state,n===0?'confirmed':'planned');assert.equal(r.financialOperationCreated,false);
  }
});
test('only exact seeded component task keys accepted',()=>{
  const v=buildSyntheticVehicle(id(1),id(2),id(3),0,now);
  const f={vehicles:[v]} as unknown as SyntheticFleet;
  assert.equal(syntheticTaskScopeAllowed(f,v.scope),true);
  assert.equal(syntheticTaskScopeAllowed(f,{...v.scope,policyRevisionId:id(9)}),false);
  assert.equal(syntheticTaskScopeAllowed(f,{...v.scope,vehicleId:id(9)}),false);
});
