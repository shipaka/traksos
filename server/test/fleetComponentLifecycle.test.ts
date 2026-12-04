import {test} from 'node:test';
import assert from 'node:assert/strict';
import {projectFleetComponents,type ComponentEvent,type ComponentIdentity} from '../src/domain/fleetComponentLifecycle.ts';
const scope={organizationId:'org',vehicleId:'truck'};
const identity=(componentId:string):ComponentIdentity=>({componentId,kind:'tire',label:'Шина',manufacturer:null,article:'A1',serial:null});
const base=(id:string,atMs:number,odometerKm:number|null=null)=>({id,actorId:'staff',atMs,recordedAtMs:atMs+1,
  odometerKm,evidence:{sourceType:'inspection' as const,sourceRef:'verified'},reason:'Подтверждённая работа'});
const reg=(d:string,t:number):ComponentEvent=>({...base('reg-'+d,t),kind:'registered',component:identity(d)});
const install=(d:string,p:string,t:number,km:number|null=null):ComponentEvent=>({...base('ins-'+d,t,km),kind:'installed',componentId:d,position:p});
const remove=(d:string,t:number,km:number|null=null):ComponentEvent=>({...base('rem-'+d,t,km),kind:'removed',componentId:d});
test('registration is not installation; confirmed mounting and removal retain serial/position/time',()=>{
  const r=projectFleetComponents(scope,[reg('a',1)],100);
  assert.equal(r.items[0].state,'registered');assert.equal(r.installedCount,0);
  const x=projectFleetComponents(scope,[reg('a',1),install('a','AX1-L',2,100),remove('a',3,150)],100);
  assert.equal(x.items[0].state,'removed');assert.equal(x.items[0].knownClosedKm,50);
  assert.equal(x.items[0].lifetimeMileageKm,null);assert.equal(x.stockMovementCreated,false);
});
test('occupied position and double installation rejected',()=>{
  assert.throws(()=>projectFleetComponents(scope,[reg('a',1),reg('b',2),install('a','AX1-L',3),install('b','ax1-l',4)],100),/component_position_occupied/);
  assert.throws(()=>projectFleetComponents(scope,[reg('a',1),install('a','AX1-L',3),{...install('a','AX1-R',4),id:'another'}],100),/component_position_occupied/);
});
test('atomic tire swap closes and reopens positions at one timestamp',()=>{
  const events=[reg('a',1),reg('b',2),install('a','AX1-L',3,100),install('b','AX1-R',4,100),
    {...base('swap',5,150),kind:'repositioned' as const,moves:[{componentId:'a',position:'AX1-R'},{componentId:'b',position:'AX1-L'}]}];
  const r=projectFleetComponents(scope,events,100);
  assert.equal(r.installedCount,2);assert.equal(r.items[0].currentPosition,'AX1-R');
  assert.equal(r.items[1].currentPosition,'AX1-L');assert.equal(r.items[0].knownClosedKm,50);
  assert.equal(r.items[0].episodes.length,2);
});
test('missing mileage is unknown; odometer rollback and future events refuse projection',()=>{
  const r=projectFleetComponents(scope,[reg('a',1),install('a','P1',2),remove('a',3,200)],100);
  assert.equal(r.items[0].unknownClosedIntervals,1);assert.equal(r.items[0].activeMileageKm,null);
  assert.throws(()=>projectFleetComponents(scope,[reg('a',1),install('a','P1',2,200),remove('a',3,100)],100),/invalid_component_event/);
  assert.throws(()=>projectFleetComponents(scope,[reg('a',100)],100),/invalid_component_event/);
});
test('cannot move into nonmoving occupied position or use unregistered component',()=>{
  assert.throws(()=>projectFleetComponents(scope,[install('a','P1',2)],100),/component_not_registered/);
  assert.throws(()=>projectFleetComponents(scope,[reg('a',1),reg('b',2),install('a','P1',3),install('b','P2',4),
    {...base('move',5),kind:'repositioned',moves:[{componentId:'a',position:'P2'}]}],100),/invalid_component_moves/);
});
