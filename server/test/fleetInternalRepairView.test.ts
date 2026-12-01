import {test} from 'node:test';
import assert from 'node:assert/strict';
import {projectFleetInternalRepair,type InternalRepairEvent} from '../src/domain/fleetInternalRepair.ts';
import {decodeInternalRepairPage,decodeInternalRepairDetail,filterInternalRepairs} from '../../web/src/screens/fleetInternalRepairView.ts';
const id=(n:number)=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const vehicle={organizationId:id(1),vehicleId:id(2)},scope={...vehicle,repairId:id(3)};
const e=(n:number,atMs:number,actorId=id(4))=>({id:id(n),atMs,actorId});
const events:InternalRepairEvent[]=[
  {...e(10,1),kind:'opened',description:'Замена детали',defectIds:[id(5)],plannedEndMs:50},
  {...e(11,2),kind:'started'},
  {...e(12,40),kind:'reported',report:{finishedAtMs:30,workSummary:'Работа',evidenceRef:id(6),
    labor:[{lineId:id(7),workerId:id(4),fromMs:3,toMs:30,description:'Монтаж'}],
    materials:[{lineId:id(8),skuId:id(9),issueId:id(15),quantity:2}]}},
  {...e(13,41,id(14)),kind:'confirmed',basis:'Проверено',evidenceRef:id(16)}
];
const repair=projectFleetInternalRepair(scope,events,100);
const raw={scope,repair,events};
const item={...repair,scope,defectCount:1};
test('confirmed repair card preserves canonical report, parts and history without financial actions',()=>{
  const d=decodeInternalRepairDetail(raw,scope);
  assert.equal(d?.state,'confirmed');assert.equal(d?.report?.laborMs,27);assert.equal(d?.report?.materials[0].quantity,2);
  assert.equal(d?.events.length,4);assert.deepEqual(d?.defectIds,[id(5)]);
});
test('wrong scope, forged state or labor total are rejected',()=>{
  assert.equal(decodeInternalRepairDetail(raw,{...scope,vehicleId:id(99)}),null);
  assert.equal(decodeInternalRepairDetail({...raw,repair:{...repair,state:'in_progress'}},scope),null);
  assert.equal(decodeInternalRepairDetail({...raw,repair:{...repair,laborMs:0}},scope),null);
  assert.equal(decodeInternalRepairDetail({...raw,events:events.slice(1)},scope),null);
});
test('page cursor, order and local filter are scoped',()=>{
  const p={scope:vehicle,after:null,items:[item],nextAfter:null};
  const d=decodeInternalRepairPage(p,vehicle,null);
  assert.equal(filterInternalRepairs(d!.items,'confirmed','замена',false).length,1);
  assert.equal(decodeInternalRepairPage({...p,items:[item,item]},vehicle,null),null);
  assert.equal(decodeInternalRepairPage({...p,nextAfter:scope.repairId},vehicle,null),null);
  assert.equal(decodeInternalRepairPage(p,vehicle,id(99)),null);
});
