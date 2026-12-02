import {test} from 'node:test';
import assert from 'node:assert/strict';
import type {Db,Queryable} from '../src/db/index.ts';
import {createFleetLeasePreferenceGrantLifecycle,type LeasePreferenceGrantLifecycleAuthority} from '../src/services/fleetLeasePreferenceGrantLifecycle.ts';
import type {LeasePreferenceApproval} from '../src/services/fleetLeasePreferenceGrantPolicy.ts';

const id=(n:number)=>'10000000-0000-4000-8000-'+String(n).padStart(12,'0');
const approval:LeasePreferenceApproval={organizationId:id(1),recipientId:id(2),membershipId:id(3),
  authorityEpoch:id(4),grantRevision:id(5),approvalEvidenceId:'evidence-a',
  vehicles:[{vehicleId:id(7),vehicleEpoch:'v-b'},{vehicleId:id(6),vehicleEpoch:'v-a'}]};
const event={organizationId:approval.organizationId,recipientId:approval.recipientId,
  authorityEpoch:approval.authorityEpoch,grantRevision:approval.grantRevision,eventId:'revocation-1'};
type Row={organization_id:string;recipient_id:string;membership_id:string;authority_epoch:string;
  grant_revision:string;approval_evidence_id:string;vehicle_manifest:unknown;revoked:boolean};
function fixture(){
  let rows:Row[]=[],gate=true,orgAllowed=true,issueAllowed=true,issueFinal=true,revokeAllowed=true,revokeFinal=true;
  const events:string[]=[];
  const db={driver:'pg',tx:async(fn:(q:Queryable)=>Promise<unknown>)=>{
    const draft=structuredClone(rows);
    const q={query:async(sql:string,p:unknown[]=[])=>{
      if(sql.startsWith('set local'))return [];
      if(sql.startsWith('select grant_revision::text')){
        events.push('live');return draft.filter(r=>r.organization_id===p[0]&&r.recipient_id===p[1]&&!r.revoked);
      }
      if(sql.startsWith('select ')){
        events.push('exact');assert.match(sql,/for update$/);
        return draft.filter(r=>r.organization_id===p[0]&&r.recipient_id===p[1]&&r.grant_revision===p[2]);
      }
      if(sql.startsWith('insert ')){
        events.push('insert');
        if(draft.some(r=>r.grant_revision===p[0]||r.authority_epoch===p[1]||r.recipient_id===p[3]&&!r.revoked))return [];
        const r:Row={grant_revision:String(p[0]),authority_epoch:String(p[1]),organization_id:String(p[2]),
          recipient_id:String(p[3]),membership_id:String(p[4]),approval_evidence_id:String(p[5]),
          vehicle_manifest:JSON.parse(String(p[6])),revoked:false};
        draft.push(r);return [r];
      }
      if(sql.startsWith('update ')){
        events.push('update');const r=draft.find(r=>r.organization_id===p[0]&&r.recipient_id===p[1]&&
          r.grant_revision===p[2]&&r.authority_epoch===p[3]&&!r.revoked);
        if(!r)return [];r.revoked=true;return [r];
      }
      throw Error('unexpected query');
    }} as unknown as Queryable;
    const result=await fn(q);rows=draft;return result;
  }} as unknown as Db;
  const authority:LeasePreferenceGrantLifecycleAuthority={
    lockOrganization:async()=>{events.push('org');return orgAllowed;},
    approveIssue:async(_q,a)=>{events.push('approve');assert.equal(Object.isFrozen(a),true);
      assert.equal(Object.isFrozen(a.vehicles),true);return issueAllowed;},
    stillIssueApproved:async()=>{events.push('issue-final');return issueFinal;},
    approveRevocation:async(_q,e,a)=>{events.push('revoke-approve');assert.equal(e.grantRevision,a.grantRevision);return revokeAllowed;},
    stillRevocationApproved:async()=>{events.push('revoke-final');return revokeFinal;}
  };
  const writer=createFleetLeasePreferenceGrantLifecycle(db,authority,()=>gate);
  return {writer,events,rows:()=>rows,disable:()=>{gate=false;},denyOrg:()=>{orgAllowed=false;},
    denyIssue:()=>{issueAllowed=false;},denyIssueFinal:()=>{issueFinal=false;},
    denyRevoke:()=>{revokeAllowed=false;},denyRevokeFinal:()=>{revokeFinal=false;}};
}
test('issuance requires exact external epoch, immutable approval and ordered final checks',async()=>{
  const m=fixture();assert.deepEqual(await m.writer.issue(approval),{status:'issued'});
  assert.deepEqual(m.events,['org','live','exact','approve','insert','issue-final','exact']);
  assert.equal(m.rows()[0]?.authority_epoch,approval.authorityEpoch);
  assert.deepEqual(m.rows()[0]?.vehicle_manifest,[...approval.vehicles].reverse());
});
test('no default or malformed approval, disabled gate or missing independent approval',async()=>{
  for(const action of ['disable','denyOrg','denyIssue'] as const){
    const m=fixture();m[action]();assert.deepEqual(await m.writer.issue(approval),{status:'unconfirmed'});
    assert.equal(m.rows().length,0);
  }
  const m=fixture();assert.deepEqual(await m.writer.issue({...approval,authorityEpoch:''}),{status:'unconfirmed'});
  assert.deepEqual(await m.writer.issue({...approval,vehicles:[approval.vehicles[0]!,approval.vehicles[0]!]}),{status:'unconfirmed'});
  assert.equal(m.events.length,0);
});
test('final issuance denial rolls back inserted grant',async()=>{
  const m=fixture();m.denyIssueFinal();assert.deepEqual(await m.writer.issue(approval),{status:'unconfirmed'});
  assert.equal(m.rows().length,0);assert.ok(m.events.includes('insert'));
});
test('existing live grant is not implicitly replaced; cross-org conflict is denied',async()=>{
  const m=fixture();await m.writer.issue(approval);
  const next={...approval,authorityEpoch:id(8),grantRevision:id(9)};
  assert.deepEqual(await m.writer.issue(next),{status:'unconfirmed'});
  assert.deepEqual(await m.writer.issue({...next,organizationId:id(10)}),{status:'unconfirmed'});
  assert.equal(m.rows().length,1);assert.equal(m.rows()[0]?.revoked,false);
});
test('exact authorized revocation remains available after issuance gate closes',async()=>{
  const m=fixture();await m.writer.issue(approval);m.disable();
  assert.deepEqual(await m.writer.revoke({...event,authorityEpoch:id(99)}),{status:'unconfirmed'});
  assert.equal(m.rows()[0]?.revoked,false);
  assert.deepEqual(await m.writer.revoke(event),{status:'revoked'});
  assert.deepEqual(await m.writer.revoke(event),{status:'already_revoked'});
  assert.equal(m.rows()[0]?.revoked,true);
});
test('revocation denial and failed final event check do not mutate history',async()=>{
  for(const action of ['denyRevoke','denyRevokeFinal'] as const){
    const m=fixture();await m.writer.issue(approval);m[action]();
    assert.deepEqual(await m.writer.revoke(event),{status:'unconfirmed'});
    assert.equal(m.rows()[0]?.revoked,false);
  }
});
test('retired epoch/revision never reissued; old revocation cannot affect a new grant',async()=>{
  const m=fixture();await m.writer.issue(approval);await m.writer.revoke(event);
  assert.deepEqual(await m.writer.issue(approval),{status:'unconfirmed'});
  assert.deepEqual(await m.writer.issue({...approval,grantRevision:id(8)}),{status:'unconfirmed'});
  const next={...approval,grantRevision:id(9),authorityEpoch:id(10)};
  assert.deepEqual(await m.writer.issue(next),{status:'issued'});
  assert.deepEqual(await m.writer.revoke(event),{status:'already_revoked'});
  assert.equal(m.rows().find(r=>r.grant_revision===next.grantRevision)?.revoked,false);
});
