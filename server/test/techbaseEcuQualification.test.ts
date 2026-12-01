import test from 'node:test';
import assert from 'node:assert/strict';
import {qualificationStatus,qualificationReference,qualificationGrantDeadline,type QualificationEvent} from '../src/domain/techbaseEcuQualification.ts';
const reviewer='00000000-0000-4000-8000-000000000001',event='00000000-0000-4000-8000-000000000002';
const now=new Date('2026-12-01T10:00:00Z'),until=new Date('2026-12-02T10:00:00Z');
const grant:QualificationEvent={reviewer_id:reviewer,revision:1,event_id:event,action:'grant',evidence_id:'fixture',valid_until:until};
test('only latest live grant is usable, expiry is exclusive',()=>{
  assert.equal(qualificationStatus(null,now),'never_granted');
  assert.equal(qualificationStatus(grant,now),'active');
  assert.equal(qualificationStatus(grant,until),'expired');
  assert.equal(qualificationReference(grant,reviewer,until),null);
  assert.equal(qualificationReference({...grant,valid_until:'invalid'},reviewer,now),null);
  assert.equal(qualificationReference(grant,'another',now),null);
});
test('revocation and fresh grant do not revive the old qualification reference',()=>{
  const revoked:QualificationEvent={...grant,revision:2,action:'revoke',evidence_id:null,valid_until:null};
  assert.equal(qualificationStatus(revoked,now),'revoked');
  assert.equal(qualificationReference(revoked,reviewer,now),null);
  const fresh={...grant,revision:3,event_id:'00000000-0000-4000-8000-000000000003'};
  assert.notEqual(qualificationReference(fresh,reviewer,now)?.reference,qualificationReference(grant,reviewer,now)?.reference);
});
test('deadline cannot exceed independently verified evidence or provisional policy cap',()=>{
  assert.equal(qualificationGrantDeadline(until,until,now),true);
  assert.equal(qualificationGrantDeadline(now,until,now),false);
  assert.equal(qualificationGrantDeadline(new Date('2026-12-03'),until,now),false);
  assert.equal(qualificationGrantDeadline(new Date('2027-04-01'),new Date('2027-05-01'),now),false);
});
