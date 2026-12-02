import {test} from 'node:test';
import assert from 'node:assert/strict';
import type {Queryable} from '../src/db/index.ts';
import {attributeConfirmedLabor} from '../src/services/fleetInternalRepairStore.ts';
import {buildRepairCommand,verifyRepairAck,type Draft,type Choices} from '../../web/src/screens/fleetInternalRepairCommands.ts';
import {projectFleetInternalRepair} from '../src/domain/fleetInternalRepair.ts';
const id=(n:number)=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const s={organizationId:id(1),vehicleId:id(2),repairId:id(3)};
const choices:Choices={defects:[{id:id(4),label:'Дефект'}],workers:[],issues:[],reports:[],confirmations:[]};
const draft:Draft={kind:'opened',note:'Работа',due:'',defectIds:[id(4)],finished:'',evidenceRef:'',labor:[],materials:[]};
test('creation requires explicit capability and scoped defect choices; response binds exact event',()=>{
  const c=buildRepairCommand(null,['opened'],draft,choices,id(5),100)!;
  assert.ok(c);assert.equal(buildRepairCommand(null,[],draft,choices,id(5),100),null);
  assert.equal(buildRepairCommand(null,['opened'],{...draft,defectIds:[id(99)]},choices,id(5),100),null);
  const events=[{kind:'opened' as const,id:id(5),actorId:id(6),atMs:100,description:'Работа',defectIds:[id(4)],plannedEndMs:null}];
  const raw={scope:s,repair:projectFleetInternalRepair(s,events,100),events,eventId:id(5)};
  assert.ok(verifyRepairAck(raw,s,c));assert.equal(verifyRepairAck({...raw,eventId:id(9)},s,c),null);
});
const report={finishedAtMs:20,workSummary:'Работа',evidenceRef:id(7),materials:[],
  labor:[{lineId:id(8),workerId:id(9),fromMs:10,toMs:20,description:'Монтаж'}]};
test('confirmed labor rejects overlap before insert, scoped by organization and worker',async()=>{
  let calls=0;
  const q={async one(sql:string,p:unknown[]){calls++;assert.match(sql,/from_ms<\$4 and to_ms>\$3/);
    assert.deepEqual(p,[s.organizationId,id(9),10,20]);return {line_id:id(90)};}} as unknown as Queryable;
  await assert.rejects(attributeConfirmedLabor(q,s,report),/repair_worker_time_already_attributed/);
  assert.equal(calls,1);
});
test('nonoverlapping labor is inserted once as historical attribution, not payroll',async()=>{
  let calls=0;
  const q={async one(sql:string,p:unknown[]){calls++;if(calls===1)return null;
    assert.match(sql,/insert into fleet_internal_repair_labor_links/);
    assert.deepEqual(p,[s.organizationId,s.vehicleId,s.repairId,id(8),id(9),10,20]);return {line_id:id(8)};}} as unknown as Queryable;
  await attributeConfirmedLabor(q,s,report);assert.equal(calls,2);
});
