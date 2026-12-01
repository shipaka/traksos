import {test} from 'node:test';
import assert from 'node:assert/strict';
import {projectFleetReportingUnits,type UnitEvent} from '../src/domain/fleetReportingUnits.ts';
import {scopedReportingUnits} from '../src/domain/fleetScopedReportingUnits.ts';
const b=(id:string,atMs:number)=>({id,atMs,actorId:'owner'});
const events:UnitEvent[]=[
 {...b('b',1),kind:'unit_created',unitId:'branch',unitKind:'branch',parentId:null,label:'Север'},
 {...b('g',2),kind:'unit_created',unitId:'group',unitKind:'group',parentId:'branch',label:'Группа'},
 {...b('x',3),kind:'unit_created',unitId:'hidden',unitKind:'group',parentId:null,label:'Скрытая'},
 {...b('a1',4),kind:'vehicle_assigned',vehicleId:'v1',unitId:'group',reason:'Перевод'},
 {...b('a2',5),kind:'vehicle_assigned',vehicleId:'v2',unitId:'group',reason:'Перевод'},
 {...b('a3',6),kind:'vehicle_assigned',vehicleId:'v3',unitId:'hidden',reason:'Перевод'},
 {...b('a4',7),kind:'vehicle_assigned',vehicleId:'v4',unitId:null,reason:'Снято'}
];
const registry=projectFleetReportingUnits('org',events,100);
const v=(vehicleId:string)=>({vehicleId,label:vehicleId});
test('existing authorized vehicle only; parent and child cannot reveal sibling vehicles or unrelated unit',()=>{
 const r=scopedReportingUnits('org',registry,[v('v1')],['v1'],true);
 assert.deepEqual(r.members.get('branch'),[v('v1')]);assert.deepEqual(r.members.get('group'),[v('v1')]);
 assert.equal(r.members.has('hidden'),false);assert.equal(r.units.length,2);assert.equal(r.accessGranted,false);
});
test('new vehicle in group does not acquire authorization; stale or unknown continuity stays unknown',()=>{
 const r=scopedReportingUnits('org',registry,[v('v1'),v('v2'),v('v4'),v('unknown')],['v1','v4'],false);
 assert.deepEqual(r.members.get('group'),[v('v1')]);assert.deepEqual(r.unknown,[v('v2'),v('unknown')]);
 assert.deepEqual(r.unassigned,[v('v4')]);assert.equal(r.complete,false);
});
test('foreign registry or forged verified scope rejected',()=>{
 assert.throws(()=>scopedReportingUnits('other',registry,[v('v1')],['v1'],true),/invalid_scoped_unit_snapshot/);
 assert.throws(()=>scopedReportingUnits('org',registry,[v('v1')],['v2'],true),/invalid_scoped_unit_snapshot/);
});
