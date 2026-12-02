import type {Db,Queryable} from '../db/index.ts';
import {decodeLeasePreferenceApproval,equalLeasePreferenceApproval,leasePreferenceApprovalColumns,
  type LeasePreferenceApproval,type LeasePreferenceApprovalRow} from './fleetLeasePreferenceGrantPolicy.ts';

export type LeasePreferenceRevocation=Readonly<{
  organizationId:string;recipientId:string;authorityEpoch:string;grantRevision:string;eventId:string;
}>;
export interface LeasePreferenceGrantLifecycleAuthority{
  // Trusted internal organization lock, not the owner's interactive session.
  // Revocation must remain possible after account/membership removal.
  lockOrganization(q:Queryable,organizationId:string):Promise<boolean>;
  // Independently verify current approval and externally established canonical
  // non-reused epoch, complete vehicle manifest, membership, legal evidence
  // and permission to issue. Acquire remaining canonical locks in order;
  // never derive authority from this command. No external I/O.
  approveIssue(q:Queryable,approval:LeasePreferenceApproval):Promise<boolean>;
  stillIssueApproved(q:Queryable,approval:LeasePreferenceApproval):Promise<boolean>;
  // Independently authenticate the trusted invalidation event and exact
  // historical grant; a revoked user's session is not needed. Must not
  // require that issuance/interactive feature gates are still enabled.
  approveRevocation(q:Queryable,event:LeasePreferenceRevocation,approval:LeasePreferenceApproval):Promise<boolean>;
  stillRevocationApproved(q:Queryable,event:LeasePreferenceRevocation,approval:LeasePreferenceApproval):Promise<boolean>;
}
type Stored=LeasePreferenceApprovalRow&{revoked:boolean};
type Result={status:'issued'|'revoked'|'already_revoked'}|{status:'unconfirmed'};
const unavailable={status:'unconfirmed'} as const;
const uuid=(v:unknown):v is string=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const id=(v:unknown):v is string=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(v);
function requireTrue(v:unknown):asserts v{if(v!==true)throw Error('lease preference lifecycle unconfirmed');}
function normalize(a:LeasePreferenceApproval):LeasePreferenceApproval|null{
  if(!a||!uuid(a.organizationId)||!uuid(a.recipientId))return null;
  return decodeLeasePreferenceApproval({organization_id:a.organizationId,recipient_id:a.recipientId,
    authority_epoch:a.authorityEpoch,grant_revision:a.grantRevision,membership_id:a.membershipId,
    approval_evidence_id:a.approvalEvidenceId,vehicle_manifest:a.vehicles},{actorId:a.recipientId},a.organizationId);
}
async function bounded(q:Queryable){
  await q.query("set local statement_timeout = '3000ms'");
  await q.query("set local lock_timeout = '1000ms'");
}
async function find(q:Queryable,a:Pick<LeasePreferenceApproval,'organizationId'|'recipientId'|'grantRevision'>){
  const rows=await q.query<Stored>('select '+leasePreferenceApprovalColumns+', (revoked_at is not null) as revoked '+
    'from fleet_lease_preference_grants where organization_id=$1::uuid and recipient_id=$2::uuid '+
    'and grant_revision=$3::uuid for update',[a.organizationId,a.recipientId,a.grantRevision]);
  if(!Array.isArray(rows)||rows.length>1)throw Error('invalid preference approval rows');
  if(rows.length===0)return null;
  const r=rows[0]!,approval=decodeLeasePreferenceApproval(r,{actorId:a.recipientId},a.organizationId);
  if(!approval||approval.grantRevision!==a.grantRevision||typeof r.revoked!=='boolean')throw Error('invalid preference approval row');
  return {approval,revoked:r.revoked};
}
/** Internal-only writer. No generated canonical epoch, no auto approval,
 * replacement, retry or public endpoint. A failed result is not proof of
 * rollback; reconcile the exact immutable revision before another action.
 * The trusted provider and all lifecycle writers must share lock order.
 */
export function createFleetLeasePreferenceGrantLifecycle(db:Db,authority:LeasePreferenceGrantLifecycleAuthority,
  allowIssue:()=>boolean){
  if(db.driver!=='pg'||typeof allowIssue!=='function'||typeof authority?.lockOrganization!=='function'||
    typeof authority?.approveIssue!=='function'||typeof authority?.stillIssueApproved!=='function'||
    typeof authority?.approveRevocation!=='function'||typeof authority?.stillRevocationApproved!=='function')
    throw Error('lease preference lifecycle dependencies');
  return {
    async issue(input:LeasePreferenceApproval):Promise<Result>{
      try{
        const a=normalize(input);
        if(!a||allowIssue()!==true)return unavailable;
        return await db.tx<Result>(async q=>{
          await bounded(q);
          requireTrue(await authority.lockOrganization(q,a.organizationId));
          requireTrue(allowIssue());
          // Lock only the selected organization. Cross-org recipient conflicts
          // fail via the partial unique index; no implicit grant replacement.
          const live=await q.query<{grant_revision:string}>(
            'select grant_revision::text from fleet_lease_preference_grants where organization_id=$1::uuid '+
            'and recipient_id=$2::uuid and revoked_at is null limit 2 for update',[a.organizationId,a.recipientId]);
          requireTrue(Array.isArray(live)&&live.length===0);
          requireTrue((await find(q,a))===null);
          requireTrue(await authority.approveIssue(q,a));
          requireTrue(allowIssue());
          const rows=await q.query<Stored>('insert into fleet_lease_preference_grants '+
            '(grant_revision,authority_epoch,organization_id,recipient_id,membership_id,approval_evidence_id,vehicle_manifest) '+
            'values($1::uuid,$2::uuid,$3::uuid,$4::uuid,$5::uuid,$6,$7::jsonb) on conflict do nothing returning '+
            leasePreferenceApprovalColumns+', (revoked_at is not null) as revoked',
            [a.grantRevision,a.authorityEpoch,a.organizationId,a.recipientId,a.membershipId,a.approvalEvidenceId,JSON.stringify(a.vehicles)]);
          const written=Array.isArray(rows)&&rows.length===1?decodeLeasePreferenceApproval(rows[0],{actorId:a.recipientId},a.organizationId):null;
          requireTrue(!!written&&rows[0]!.revoked===false&&equalLeasePreferenceApproval(written,a));
          requireTrue(await authority.stillIssueApproved(q,a));
          const final=await find(q,a);
          requireTrue(!!final&&!final.revoked&&equalLeasePreferenceApproval(final.approval,a));
          requireTrue(allowIssue());
          return {status:'issued'};
        });
      }catch{return unavailable;}
    },
    async revoke(input:LeasePreferenceRevocation):Promise<Result>{
      try{
        if(!input||!uuid(input.organizationId)||!uuid(input.recipientId)||!uuid(input.authorityEpoch)||
          !uuid(input.grantRevision)||!id(input.eventId))return unavailable;
        const event=Object.freeze({organizationId:input.organizationId,recipientId:input.recipientId,
          authorityEpoch:input.authorityEpoch,grantRevision:input.grantRevision,eventId:input.eventId});
        // Intentionally independent of allowIssue: policy shutdown must not
        // prevent an independently authorized security revocation.
        return await db.tx<Result>(async q=>{
          await bounded(q);
          requireTrue(await authority.lockOrganization(q,event.organizationId));
          const original=await find(q,event);
          if(!original||original.approval.authorityEpoch!==event.authorityEpoch)throw Error('unknown exact grant');
          const a=original.approval;
          requireTrue(await authority.approveRevocation(q,event,a));
          if(!original.revoked){
            const rows=await q.query<Stored>('update fleet_lease_preference_grants set revoked_at=clock_timestamp() '+
              'where organization_id=$1::uuid and recipient_id=$2::uuid and grant_revision=$3::uuid '+
              'and authority_epoch=$4::uuid and revoked_at is null returning '+leasePreferenceApprovalColumns+
              ', (revoked_at is not null) as revoked',[a.organizationId,a.recipientId,a.grantRevision,a.authorityEpoch]);
            const updated=Array.isArray(rows)&&rows.length===1?decodeLeasePreferenceApproval(rows[0],{actorId:a.recipientId},a.organizationId):null;
            requireTrue(!!updated&&rows[0]!.revoked===true&&equalLeasePreferenceApproval(updated,a));
          }
          requireTrue(await authority.stillRevocationApproved(q,event,a));
          const final=await find(q,event);
          requireTrue(!!final&&final.revoked&&equalLeasePreferenceApproval(final.approval,a));
          return {status:original.revoked?'already_revoked':'revoked'};
        });
      }catch{return unavailable;}
    }
  };
}
