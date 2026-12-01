import {test} from 'node:test';
import assert from 'node:assert/strict';
import {projectFleetReportingUnits,type UnitEvent} from '../src/domain/fleetReportingUnits.ts';
import {decodeReportingUnits,buildReportingUnitCommand,verifyReportingUnitAck,type Draft} from '../../web/src/screens/fleetReportingUnitView.ts';
const id=(n:number)=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const org=id(1),branch=id(2),vehicle=id(3),actor=id(4);
const events:UnitEvent[]=[{id:id(5),actorId:actor,atMs:10,kind:'unit_created',unitId:branch,unitKind:'branch',parentId:null,label:'Север'},
  {id:id(6),actorId:actor,atMs:20,kind:'vehicle_assigned',vehicleId:vehicle,unitId:branch,reason:'Назначение'}];
const raw=projectFleetReportingUnits(org,events,100),r=decodeReportingUnits(raw,org)!;
const choices={vehicles:[{id:vehicle,label:'ТС'}],memberships:[]};
const draft:Draft={kind:'vehicle_assigned',unitId:'',unitKind:'branch',parentId:'',label:'',vehicleId:vehicle,membershipId:'',reason:'Перевод'};
test('scoped registry verifies hierarchy, event count and current assignment',()=>{
  assert.equal(r.vehicles[0].currentUnitId,branch);
  assert.equal(decodeReportingUnits(raw,id(99)),null);
  assert.equal(decodeReportingUnits({...raw,version:3},org),null);
  assert.equal(decodeReportingUnits({...raw,vehicles:[{...raw.vehicles[0],currentUnitId:null}]},org),null);
});
test('commands require exact capability and available vehicle; archive occupied unit refused',()=>{
  assert.ok(buildReportingUnitCommand(r,draft,['vehicle_assigned'],choices,id(7),id(8)));
  assert.equal(buildReportingUnitCommand(r,draft,[],choices,id(7),id(8)),null);
  assert.equal(buildReportingUnitCommand(r,{...draft,vehicleId:id(99)},['vehicle_assigned'],choices,id(7),id(8)),null);
  assert.equal(buildReportingUnitCommand(r,{...draft,kind:'unit_archived',unitId:branch},['unit_archived'],choices,id(7),id(8)),null);
});
test('ack must confirm exact scoped event and version',()=>{
  const cmd=buildReportingUnitCommand(r,draft,['vehicle_assigned'],choices,id(7),id(8))!;
  const e:UnitEvent={kind:'vehicle_assigned',vehicleId:vehicle,unitId:null,reason:'Перевод',id:id(7),actorId:actor,atMs:30};
  const ack={scope:{organizationId:org},eventId:e.id,event:e,registry:projectFleetReportingUnits(org,[...events,e],100)};
  assert.equal(verifyReportingUnitAck(ack,org,cmd)?.vehicles[0].currentUnitId,null);
  assert.equal(verifyReportingUnitAck({...ack,event:{...e,reason:'Другое'}},org,cmd),null);
});
