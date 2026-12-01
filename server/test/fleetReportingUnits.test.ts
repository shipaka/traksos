import {test} from 'node:test';
import assert from 'node:assert/strict';
import {projectFleetReportingUnits,reportingUnitWindows,type UnitEvent,type UnitKind} from '../src/domain/fleetReportingUnits.ts';
const b=(id:string,atMs:number)=>({id,actorId:'owner',atMs});
const create=(unitId:string,unitKind:UnitKind,parentId:string|null,atMs:number):UnitEvent=>
  ({...b('create-'+unitId,atMs),kind:'unit_created',unitId,unitKind,parentId,label:unitId});
const assign=(unitId:string|null,atMs:number):UnitEvent=>
  ({...b('assign-'+atMs,atMs),kind:'vehicle_assigned',vehicleId:'truck',unitId,reason:'Перевод'});
const responsible=(unitId:string,membershipId:string|null,atMs:number):UnitEvent=>
  ({...b('responsible-'+atMs,atMs),kind:'responsible_changed',unitId,membershipId,reason:'Назначение'});
const archive=(unitId:string,atMs:number):UnitEvent=>({...b('archive-'+atMs,atMs),kind:'unit_archived',unitId,reason:'Закрытие'});
const branch=create('branch','branch',null,1),base=create('base','base','branch',2),group=create('group','group','base',3);
test('one primary unit and historical attribution, no implicit access',()=>{
  const p=projectFleetReportingUnits('org',[branch,base,group,assign('base',10),assign('group',30),assign(null,60)],100);
  assert.equal(p.vehicles[0].currentUnitId,null);assert.equal(p.accessGranted,false);
  assert.deepEqual(reportingUnitWindows(p,'truck',0,100),[
    {fromMs:0,toMs:10,state:'unknown',unitId:null},{fromMs:10,toMs:30,state:'assigned',unitId:'base'},
    {fromMs:30,toMs:60,state:'assigned',unitId:'group'},{fromMs:60,toMs:100,state:'unassigned',unitId:null}]);
});
test('responsible membership history stays separate from vehicle permissions',()=>{
  const p=projectFleetReportingUnits('org',[branch,responsible('branch','membership-1',4),responsible('branch','membership-2',5)],100);
  assert.equal(p.units[0].recordedResponsibleMembershipId,'membership-2');
  assert.equal(p.units[0].responsibles.length,2);assert.equal(p.employmentChanged,false);
});
test('archive requires no active children, assigned vehicles or recorded responsible',()=>{
  assert.throws(()=>projectFleetReportingUnits('org',[branch,base,archive('branch',3)],100),/reporting_unit_not_empty/);
  assert.throws(()=>projectFleetReportingUnits('org',[branch,assign('branch',3),archive('branch',4)],100),/reporting_unit_not_empty/);
  assert.throws(()=>projectFleetReportingUnits('org',[branch,responsible('branch','m',3),archive('branch',4)],100),/reporting_unit_not_empty/);
  const p=projectFleetReportingUnits('org',[branch,assign('branch',3),assign(null,4),archive('branch',5)],100);
  assert.equal(p.units[0].archivedAtMs,5);
  assert.equal(reportingUnitWindows(p,'truck',0,10)[1].unitId,'branch');
});
test('unknown parent, invalid nesting and archived unit assignment rejected',()=>{
  assert.throws(()=>projectFleetReportingUnits('org',[create('x','base','missing',1)],100),/reporting_unit_not_active/);
  assert.throws(()=>projectFleetReportingUnits('org',[branch,base,create('b2','branch','base',3)],100),/invalid_reporting_unit_parent/);
  assert.throws(()=>projectFleetReportingUnits('org',[branch,archive('branch',2),assign('branch',3)],100),/reporting_unit_not_active/);
});
test('unknown is not explicit unassigned, same-time transfers do not double count',()=>{
  const p=projectFleetReportingUnits('org',[branch,base,assign('base',10),{...assign('branch',10),id:'same-time'},assign(null,20)],100);
  assert.deepEqual(reportingUnitWindows(p,'truck',5,25),[
    {fromMs:5,toMs:10,state:'unknown',unitId:null},{fromMs:10,toMs:20,state:'assigned',unitId:'branch'},
    {fromMs:20,toMs:25,state:'unassigned',unitId:null}]);
  assert.equal(reportingUnitWindows(p,'unknown',0,100)[0].state,'unknown');
});
