import test from 'node:test';
import assert from 'node:assert/strict';
import type {Queryable} from '../src/db/index.ts';
import {FleetDefectCanonicalClosure,type DefectClosurePolicy,type CanonicalDefectProjector} from '../src/services/fleetDefectCanonicalClosure.ts';
const id=(n:number)=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const scope={actorId:id(1),organizationId:id(2),ownerId:id(3),vehicleId:id(4),sheetId:id(5),revision:2,defectId:'d1'};
const canonicalDefectId=id(6),bindingId=id(7),reviewerId=id(8),confirmationRef=id(9),repairRef=id(10),repairEvidenceRef=id(11);
const eventId=id(12),at=1000,now=2000;
const mapping={scope,canonicalDefectId,bindingId,authorityStamp:'a1',bindingStamp:'b1',confirmedAtMs:500};
const events=[{sequence:1,event_id:id(13),actor_id:id(14),at_ms:600,payload:{kind:'reported'}},
  {sequence:2,event_id:eventId,actor_id:reviewerId,at_ms:String(at),payload:{kind:'confirmed',evidenceRef:confirmationRef,reason:'Проверено'}}];
// Mock projector represents a canonical validated stream. Real lifecycle
// integration is a separate acceptance gate; this fixture is not a valid repair sequence.
function fixture(o:{denied?:boolean;foreign?:boolean;mappingChanged?:boolean;missing?:boolean;
  changed?:boolean;open?:boolean;wrongProjection?:boolean;wrongProof?:boolean;revoked?:boolean;
  mismatch?:boolean;old?:boolean}={}) {
  let reads=0,maps=0,verifies=0;
  const q={one:async(sql:string,p:unknown[])=>{
    assert.match(sql,/for share/);assert.deepEqual(p,[scope.organizationId,scope.vehicleId,canonicalDefectId]);
    return o.missing?null:{defect_id:canonicalDefectId};
  },query:async(sql:string,p:unknown[])=>{
    assert.match(sql,/fleet_defect_events/);assert.deepEqual(p,[scope.organizationId,scope.vehicleId,canonicalDefectId]);
    reads++;return o.changed&&reads>1?[events[0]]:events;
  }} as Queryable;
  const policy:DefectClosurePolicy={
    mapping:async(tx,s)=>{
      assert.equal(tx,q);assert.deepEqual(s,scope);maps++;
      return o.denied?null:{...mapping,scope:o.foreign?{...scope,vehicleId:id(99)}:scope,
        bindingStamp:o.mappingChanged&&maps>1?'b2':'b1',confirmedAtMs:o.old?1500:500};
    },
    verify:async(tx,c)=>{
      assert.equal(tx,q);verifies++;return {...c,verified:!(o.revoked&&verifies>1),
        confirmationRef:o.wrongProof?id(99):c.confirmationRef};
    },
  };
  const projector:CanonicalDefectProjector={project:(s,rows,asOf)=>{
    assert.deepEqual(s,{organizationId:scope.organizationId,vehicleId:scope.vehicleId,defectId:canonicalDefectId});
    assert.deepEqual(rows,events);assert.equal(asOf,now);
    return {ownerId:scope.organizationId,vehicleId:scope.vehicleId,
      defectId:o.wrongProjection?id(99):canonicalDefectId,status:o.open?'open':'resolved',
      confirmationRef:o.mismatch?id(99):confirmationRef,repairRef,repairEvidenceRef,resolvedAtMs:at};
  }};
  const service=new FleetDefectCanonicalClosure(policy,projector);
  return {read:()=>service.read(q,scope,now),counts:()=>[reads,maps,verifies]};
}
test('exact canonical stream and independent confirmation proof are checked twice',async()=>{
  const f=fixture(),r=await f.read();assert.equal(r.status,'verified');
  if(r.status==='verified'){assert.equal(r.proof.confirmationEventId,eventId);assert.equal(r.proof.version,2);}
  assert.deepEqual(f.counts(),[2,2,2]);
});
test('unresolved or reopened stream cannot be treated as closed',async()=>{
  const f=fixture({open:true});assert.deepEqual(await f.read(),{status:'not_confirmed'});
  assert.deepEqual(f.counts(),[2,2,0]);
});
test('missing or foreign mapping denied before reading events',async()=>{
  for(const o of [{denied:true},{foreign:true}]){
    const f=fixture(o);await assert.rejects(f.read(),{status:403});assert.deepEqual(f.counts(),[0,1,0]);
  }
});
test('missing canonical stream or foreign projection is not closure',async()=>{
  await assert.rejects(fixture({missing:true}).read(),{status:409});
  await assert.rejects(fixture({wrongProjection:true}).read(),{status:409});
});
test('mismatched evidence or earlier closure cannot confirm this occurrence',async()=>{
  await assert.rejects(fixture({mismatch:true}).read(),{status:409});
  await assert.rejects(fixture({old:true}).read(),{status:409});
  await assert.rejects(fixture({wrongProof:true}).read(),{status:403});
});
test('stream or mapping changes reject release',async()=>{
  await assert.rejects(fixture({changed:true}).read(),{status:409});
  await assert.rejects(fixture({mappingChanged:true}).read(),{status:409});
});
test('revoked evidence after first verification fails closed',async()=>{
  await assert.rejects(fixture({revoked:true}).read(),{status:409});
});
