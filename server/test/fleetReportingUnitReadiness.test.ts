import {test} from 'node:test';
import assert from 'node:assert/strict';
import {projectFleetReportingUnits,type UnitEvent} from '../src/domain/fleetReportingUnits.ts';
import {summarizeReportingUnitReadiness} from '../src/domain/fleetReportingUnitReadiness.ts';
const b=(id:string,atMs:number)=>({id,atMs,actorId:'owner'});
const events:UnitEvent[]=[
 {...b('a',1),kind:'unit_created',unitId:'A',unitKind:'branch',parentId:null,label:'A'},
 {...b('b',2),kind:'unit_created',unitId:'B',unitKind:'branch',parentId:null,label:'B'},
 {...b('g',3),kind:'unit_created',unitId:'G',unitKind:'group',parentId:'A',label:'G'},
 {...b('x',10),kind:'vehicle_assigned',vehicleId:'truck',unitId:'G',reason:'Начало'},
 {...b('y',50),kind:'vehicle_assigned',vehicleId:'truck',unitId:'B',reason:'Перевод'},
 {...b('z',80),kind:'vehicle_assigned',vehicleId:'truck',unitId:null,reason:'Снято'}
];
const registry=projectFleetReportingUnits('org',events,100);
const base={organizationId:'org',period:{fromMs:0,toMs:100},level:'branch' as const,registry,
 members:[{vehicleId:'truck',fromMs:5,toMs:90}],evidence:[
 {vehicleId:'truck',fromMs:10,toMs:60,state:'down' as const,confirmed:true},
 {vehicleId:'truck',fromMs:30,toMs:40,state:'ready' as const,confirmed:true}]};
test('transfer splits exposure and confirmed downtime exactly once across branches',()=>{
 const r=summarizeReportingUnitReadiness(base);
 assert.equal(r.summary.exposureMs,85);assert.equal(r.summary.downMs,40);assert.equal(r.summary.conflictMs,10);
 assert.equal(r.items.find(x=>x.unitId==='A')?.exposureMs,40);
 assert.equal(r.items.find(x=>x.unitId==='A')?.downMs,30);
 assert.equal(r.items.find(x=>x.unitId==='B')?.downMs,10);
 assert.equal(r.items.find(x=>x.bucket==='unknown')?.exposureMs,5);
 assert.equal(r.items.find(x=>x.bucket==='unassigned')?.exposureMs,10);
 assert.equal(r.vehicleCountsAdditive,false);
});
test('primary attribution and group-level missing ancestor use distinct buckets',()=>{
 const r=summarizeReportingUnitReadiness({...base,level:'primary'});
 assert.equal(r.items.find(x=>x.unitId==='G')?.exposureMs,40);
 const g=summarizeReportingUnitReadiness({...base,level:'group'});
 assert.equal(g.items.find(x=>x.bucket==='no_matching_ancestor')?.exposureMs,30);
});
test('membership gaps excluded and same vehicle counted once in each bucket',()=>{
 const r=summarizeReportingUnitReadiness({...base,members:[{vehicleId:'truck',fromMs:10,toMs:20},{vehicleId:'truck',fromMs:40,toMs:50}]});
 assert.equal(r.summary.exposureMs,20);assert.equal(r.items.length,1);assert.equal(r.items[0].vehicleCount,1);
});
test('foreign registry or observation without authorized membership rejected',()=>{
 assert.throws(()=>summarizeReportingUnitReadiness({...base,organizationId:'other'}),/invalid_unit_readiness/);
 assert.throws(()=>summarizeReportingUnitReadiness({...base,evidence:[{...base.evidence[0],vehicleId:'other'}]}),/invalid_unit_readiness/);
});
