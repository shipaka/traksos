import {test} from 'node:test';
import assert from 'node:assert/strict';
import {fleetVehicleReadinessTimeline,fleetTechnicalReadiness} from '../src/domain/fleetTechnicalReadiness.ts';
import {decodeReadinessTimeline} from '../../web/src/screens/fleetReadinessTimelineView.ts';
const vehicleId='truck',organizationId='org',period={fromMs:0,toMs:100};
const members=[{vehicleId,fromMs:10,toMs:90}];
const evidence=[{vehicleId,fromMs:20,toMs:50,state:'ready' as const,confirmed:true},
  {vehicleId,fromMs:40,toMs:70,state:'down' as const,confirmed:true},
  {vehicleId,fromMs:70,toMs:80,state:'ready' as const,confirmed:false}];
test('timeline uses same sweep as aggregate, including conflict, unknown and outside fleet',()=>{
  const t=fleetVehicleReadinessTimeline(vehicleId,period,members,evidence),r=fleetTechnicalReadiness(period,members,evidence);
  assert.deepEqual(t.spans.map(s=>[s.fromMs,s.toMs,s.state]),[
    [0,10,'outside_fleet'],[10,20,'unknown'],[20,40,'ready'],[40,50,'conflict'],[50,70,'down'],[70,90,'unknown'],[90,100,'outside_fleet']]);
  assert.equal(t.summary.unknownMs,40);assert.equal(t.summary.conflictMs,10);
  assert.equal(t.summary.downMs,r.downMs);assert.equal(t.summary.readinessPct,r.readinessPct);
});
test('overlapping identical evidence coalesces; foreign vehicle rejected',()=>{
  const t=fleetVehicleReadinessTimeline(vehicleId,period,members,[...evidence,{...evidence[0],fromMs:25,toMs:35}]);
  assert.equal(t.spans.length,7);
  assert.throws(()=>fleetVehicleReadinessTimeline(vehicleId,period,[{...members[0],vehicleId:'foreign'}],evidence),/scope/);
});
test('decoder checks complete chronological partition and exact aggregate',()=>{
  const timeline=fleetVehicleReadinessTimeline(vehicleId,period,members,evidence);
  const raw={scope:{organizationId,vehicleId,period},status:'available',reason:null,timeline};
  const req={organizationId,vehicleId,...period};
  assert.equal(decodeReadinessTimeline(raw,req)?.timeline?.summary.conflictMs,10);
  assert.equal(decodeReadinessTimeline({...raw,timeline:{...timeline,spans:timeline.spans.slice(1)}},req),null);
  assert.equal(decodeReadinessTimeline({...raw,timeline:{...timeline,summary:{...timeline.summary,unknownMs:0}}},req),null);
  assert.equal(decodeReadinessTimeline(raw,{...req,vehicleId:'foreign'}),null);
});
test('unknown historical coverage is not an all-ready timeline',()=>{
  const req={organizationId,vehicleId,...period};
  assert.equal(decodeReadinessTimeline({scope:{organizationId,vehicleId,period},status:'unavailable',reason:'historical_source_unavailable',timeline:null},req)?.status,'unavailable');
  const t=fleetVehicleReadinessTimeline(vehicleId,period,members,[]);
  assert.equal(t.summary.readinessPct,null);assert.equal(t.summary.unknownMs,80);
});
