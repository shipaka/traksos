import test from 'node:test';
import assert from 'node:assert/strict';
import type {Queryable} from '../src/db/index.ts';
import type {CanonicalClosureProof} from '../src/services/fleetDefectCanonicalClosure.ts';
import {FleetDefectInternalRepairProof,canonicalDefectProjector,canonicalRepairProjector,
  type InternalRepairProjector,type RepairEvidenceAuthority} from '../src/services/fleetDefectInternalRepairProof.ts';
const id=(n:number)=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const c:Omit<CanonicalClosureProof,'verified'>={scope:{actorId:id(1),organizationId:id(2),
  ownerId:id(3),vehicleId:id(4),sheetId:id(5),revision:2,defectId:'d1'},bindingId:id(6),
  canonicalDefectId:id(7),authorityStamp:'a1',bindingStamp:'b1',version:6,
  confirmationEventId:id(8),reviewerId:id(9),confirmationRef:id(10),repairRef:id(11),
  repairEvidenceRef:id(12),resolvedAtMs:2000};
const repairConfirmedBy=id(13),repairConfirmationRef=id(14);
const rows=[{sequence:1,event_id:id(15),actor_id:id(16),at_ms:1000,payload:{kind:'opened'}},
  {sequence:2,event_id:id(17),actor_id:repairConfirmedBy,at_ms:'1500',
    payload:{kind:'confirmed',basis:'Проверено',evidenceRef:repairConfirmationRef}}];
// Stub projection exercises the bridge contract, not the real state machine.
function fixture(o:{missing?:boolean;changed?:boolean;foreign?:boolean;wrongDefect?:boolean;
  wrongReport?:boolean;unconfirmed?:boolean;selfConfirmed?:boolean;late?:boolean;
  denied?:boolean;revoked?:boolean;wrongProof?:boolean}={}){
  let reads=0,checks=0;
  const q={one:async(sql:string,p:unknown[])=>{
    assert.match(sql,/for share/);assert.deepEqual(p,[c.scope.organizationId,c.scope.vehicleId,c.repairRef]);
    return o.missing?null:{repair_id:c.repairRef};
  },query:async(sql:string,p:unknown[])=>{
    assert.match(sql,/fleet_internal_repair_events/);assert.deepEqual(p,[c.scope.organizationId,c.scope.vehicleId,c.repairRef]);
    reads++;return o.changed&&reads>1?[rows[0]]:rows;
  }} as Queryable;
  const projector:InternalRepairProjector={project:(s,events,now)=>{
    assert.deepEqual(s,{organizationId:c.scope.organizationId,vehicleId:c.scope.vehicleId,repairId:c.repairRef});
    assert.deepEqual(events,rows);assert.equal(now,c.resolvedAtMs);
    return {...s,vehicleId:o.foreign?id(99):s.vehicleId,recordType:'internal_repair',
      state:o.unconfirmed?'awaiting_confirmation':'confirmed',version:2,
      defectIds:[o.wrongDefect?id(99):c.canonicalDefectId],confirmedAtMs:o.late?2500:1500,
      confirmedBy:repairConfirmedBy,confirmationRef:repairConfirmationRef,
      reportedBy:o.selfConfirmed?repairConfirmedBy:id(16),
      report:{finishedAtMs:1400,evidenceRef:o.wrongReport?id(99):c.repairEvidenceRef},
      platformOrderCreated:false,stockMovementCreated:false,financialOperationCreated:false,roadworthinessAssessed:false};
  }};
  const authority:RepairEvidenceAuthority={verify:async(tx,challenge,a)=>{
    assert.equal(tx,q);assert.deepEqual(challenge,c);assert.equal(a.repairConfirmationRef,repairConfirmationRef);
    checks++;return {...a,verified:!o.denied&&!(o.revoked&&checks>1),
      defectConfirmationRef:o.wrongProof?id(99):a.defectConfirmationRef};
  }};
  return {run:()=>new FleetDefectInternalRepairProof(projector,authority).verify(q,c),counts:()=>[reads,checks]};
}
test('exact canonical repair and independent evidence proof are both required',async()=>{
  const f=fixture();assert.deepEqual(await f.run(),{...c,verified:true});assert.deepEqual(f.counts(),[2,2]);
});
test('unconfirmed or missing repair cannot verify closure',async()=>{
  await assert.rejects(fixture({unconfirmed:true}).run(),{status:409});
  await assert.rejects(fixture({missing:true}).run(),{status:409});
});
test('foreign repair, incorrect defect or report reference reject before evidence grant',async()=>{
  for(const o of [{foreign:true},{wrongDefect:true},{wrongReport:true}]){
    const f=fixture(o);await assert.rejects(f.run(),{status:409});assert.equal(f.counts()[1],0);
  }
});
test('self confirmation and post-closure repair confirmation rejected',async()=>{
  await assert.rejects(fixture({selfConfirmed:true}).run(),{status:409});
  await assert.rejects(fixture({late:true}).run(),{status:409});
});
test('independent grant denial or mismatched proof rejects closure',async()=>{
  await assert.rejects(fixture({denied:true}).run(),{status:403});
  await assert.rejects(fixture({wrongProof:true}).run(),{status:403});
});
test('changed stream or revoked evidence denies release',async()=>{
  await assert.rejects(fixture({changed:true}).run(),{status:409});
  await assert.rejects(fixture({revoked:true}).run(),{status:409});
});
test('composition forwards exact canonical decoder output and organization key',()=>{
  const decoded=[{id:'event'}];
  const decode=(r:Parameters<InternalRepairProjector['project']>[1])=>{assert.deepEqual(r,rows);return decoded;};
  const repair=canonicalRepairProjector(decode,(s,e,n)=>{assert.equal(e,decoded);return {s,n};});
  const scope={organizationId:c.scope.organizationId,vehicleId:c.scope.vehicleId,repairId:c.repairRef};
  assert.deepEqual(repair.project(scope,rows,2000),{s:scope,n:2000});
  const defect=canonicalDefectProjector(decode,(s,e,n)=>{assert.equal(e,decoded);return {s,n};});
  assert.deepEqual(defect.project({organizationId:scope.organizationId,vehicleId:scope.vehicleId,
    defectId:c.canonicalDefectId},rows,2000),{s:{ownerId:scope.organizationId,
    vehicleId:scope.vehicleId,defectId:c.canonicalDefectId},n:2000});
});
