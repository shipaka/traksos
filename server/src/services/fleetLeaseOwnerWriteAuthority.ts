import {fleetLeaseRootOwnerPreflight,lockFleetLeaseOrganization,fleetLeaseOwnerMembership} from './fleetLeaseOrganizationBoundary.ts';
import type {Queryable} from '../db/index.ts';
import type {LeaseCalendarSession,LeaseCalendarScope} from './fleetLeaseCalendar.ts';
import type {LeaseAppendAuthority,LeaseAppendCommand} from './fleetLeaseContractAppend.ts';
import {bindFleetLeasePublishedGrant,createFleetLeasePublicationWriter,type LeasePublication,
  type LeasePublicationPolicy} from './fleetLeaseContractPublication.ts';
import {leaseContractManifestDigest,leaseContractRevisionDigest,readFleetLeaseContractRows,
  type LeaseSnapshotGrant} from './fleetLeaseContractSnapshot.ts';

type WriteGrant=Omit<LeaseSnapshotGrant,'manifestDigest'> & {
  ownerId:string;coverage:'complete'|'partial';writeGrantId:string;nextSnapshotRevision:string;
};
export interface LeaseOwnerWritePolicy {
  // Independently select the canonical organization from authenticated actor.
  // Non-locking hint only: never trust the command's organization as selection.
  selectOrganization(q:Queryable,c:LeaseCalendarSession):Promise<string|null>;
  // After organization row lock, acquire compatible authority locks; do not
  // lock vehicles/accounts/session here. Recheck all policy after final locks.
  lockScope(q:Queryable,c:LeaseCalendarSession,command:Readonly<LeaseAppendCommand>,organizationId:string):Promise<WriteGrant|null>;
  allowCurrentPublication(q:Queryable,c:LeaseCalendarSession,grant:Readonly<WriteGrant>,
    publication:Readonly<LeasePublication>):Promise<boolean>;
  // Recheck exact command and grant, irreversible epochs, membership, party
  // rights, sandbox and document revocation, including after publication.
  stillAuthorized(q:Queryable,c:LeaseCalendarSession,grant:Readonly<WriteGrant>,
    command:Readonly<LeaseAppendCommand>,scope:LeaseCalendarScope):Promise<boolean>;
  approveLifecycle(q:Queryable,c:LeaseCalendarSession,grant:Readonly<WriteGrant>,
    command:Readonly<LeaseAppendCommand>):Promise<boolean>;
  verifiedDocuments:LeaseAppendAuthority['verifiedDocuments'];
  publication:LeasePublicationPolicy;
}
type Context={caller:LeaseCalendarSession;command:Readonly<LeaseAppendCommand>;
  grant:Readonly<WriteGrant>;membershipId:string;oldManifest:string;publishedManifest?:string};
const uuid=(v:unknown):v is string=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const id=(v:unknown):v is string=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(v);
const hash=(v:unknown):v is string=>typeof v==='string'&&/^[0-9a-f]{64}$/.test(v);
const sameScope=(a:LeaseCalendarScope,b:LeaseCalendarScope)=>!!a&&!!b&&a.organizationId===b.organizationId&&
  a.authorityEpoch===b.authorityEpoch&&a.snapshotRevision===b.snapshotRevision;
const sameCaller=(a:LeaseCalendarSession,b:LeaseCalendarSession)=>!!b&&a.actorId===b.actorId&&a.sessionHash===b.sessionHash;
const sameCommand=(a:Readonly<LeaseAppendCommand>,b:Readonly<LeaseAppendCommand>)=>!!b&&!!b.row&&
  a.requestId===b.requestId&&a.expectedRevision===b.expectedRevision&&
  leaseContractRevisionDigest(a.row)===leaseContractRevisionDigest(b.row);

async function lockOwner(q:Queryable,c:LeaseCalendarSession):Promise<boolean>{
  if(!c||!uuid(c.actorId)||!hash(c.sessionHash))return false;
  const users=await q.query<{actor_id:string}>(
    "select id::text as actor_id from users where id=$1::uuid and status='active' "+
    "and deleted_at is null and delete_requested_at is null and admin_preview_until is null "+
    "and owner_id is null and roles=array['client']::text[] for update",[c.actorId]);
  if(users.length!==1||users[0]?.actor_id!==c.actorId)return false;
  const sessions=await q.query<{actor_id:string}>(
    "select user_id::text as actor_id from sessions where token_hash=$1 and user_id=$2::uuid "+
    "and expires_at>clock_timestamp() for update",[c.sessionHash,c.actorId]);
  return sessions.length===1&&sessions[0]?.actor_id===c.actorId;
}
async function lockVehicles(q:Queryable,c:LeaseCalendarSession,g:Readonly<WriteGrant>):Promise<boolean>{
  const ids=g.vehicles.map(v=>v.vehicleId).sort();
  const rows=await q.query<{vehicle_id:string}>(
    "select id::text as vehicle_id from vehicles where owner_id=$1::uuid and id=any($2::uuid[]) "+
    "order by id for update",[c.actorId,ids]);
  return Array.isArray(rows)&&rows.length===ids.length&&rows.every((r,i)=>r?.vehicle_id===ids[i]);
}

/** Internal C-compatible composition, never a public endpoint. A transaction
 * Queryable identifies one db.tx attempt; no grant shared across retries.
 * Policy and SQL errors propagate to the outer transaction for rollback.
 */
export function createFleetLeaseOwnerWriteAuthority(policy:LeaseOwnerWritePolicy):LeaseAppendAuthority{
  const contexts=new WeakMap<Queryable,Context>();
  const writer=createFleetLeasePublicationWriter(policy.publication);
  const nextScope=(x:Context)=>({...x.grant.scope,snapshotRevision:x.grant.nextSnapshotRevision});
  const get=(q:Queryable,c:LeaseCalendarSession)=>{const x=contexts.get(q);return x&&sameCaller(x.caller,c)?x:null;};
  async function live(q:Queryable,x:Context,scope:LeaseCalendarScope):Promise<boolean>{
    return await lockVehicles(q,x.caller,x.grant)&&await lockOwner(q,x.caller)&&
      await fleetLeaseOwnerMembership(q,scope.organizationId,x.caller.actorId,true)===x.membershipId&&
      await policy.stillAuthorized(q,x.caller,x.grant,x.command,scope)===true;
  }
  async function published(q:Queryable,x:Context,scope:LeaseCalendarScope,expected:string):Promise<boolean>{
    const bound=await bindFleetLeasePublishedGrant(q,{scope,vehicles:x.grant.vehicles},
      (tx,p)=>policy.allowCurrentPublication(tx,x.caller,x.grant,p));
    if(!bound||bound.manifestDigest!==expected)return false;
    const rows=await readFleetLeaseContractRows(q,scope);
    return Array.isArray(rows)&&rows.length<=5000&&
      leaseContractManifestDigest(scope,bound.vehicles,rows)===expected;
  }
  return {
    async lockAndAuthorize(q,c,command){
      contexts.delete(q);
      if(!command||!command.row||!uuid(command.requestId)||!uuid(command.row.vehicleId)||
        !await fleetLeaseRootOwnerPreflight(q,c))return null;
      const caller=Object.freeze({...c});
      const frozen=Object.freeze({...command,row:Object.freeze({...command.row})});
      const organizationId=await policy.selectOrganization(q,caller);
      if(!uuid(organizationId)||organizationId!==frozen.row.organizationId||
        !await lockFleetLeaseOrganization(q,organizationId,caller.actorId))return null;
      const raw=await policy.lockScope(q,caller,frozen,organizationId);
      if(!raw||raw.ownerId!==caller.actorId||raw.coverage!=='complete'||!id(raw.writeGrantId)||
        !raw.scope||!id(raw.scope.organizationId)||!id(raw.scope.authorityEpoch)||!id(raw.scope.snapshotRevision)||
        !id(raw.nextSnapshotRevision)||raw.nextSnapshotRevision===raw.scope.snapshotRevision||
        raw.scope.organizationId!==frozen.row.organizationId||raw.scope.authorityEpoch!==frozen.row.authorityEpoch||
        !Array.isArray(raw.vehicles)||raw.vehicles.length>5000)return null;
      const seen=new Map<string,string>();
      for(const v of raw.vehicles){
        if(!v||!uuid(v.vehicleId)||!id(v.vehicleEpoch)||seen.has(v.vehicleId))return null;
        seen.set(v.vehicleId,v.vehicleEpoch);
      }
      if(seen.get(frozen.row.vehicleId)!==frozen.row.vehicleEpoch)return null;
      const grant=Object.freeze({ownerId:raw.ownerId,coverage:'complete' as const,writeGrantId:raw.writeGrantId,
        scope:Object.freeze({...raw.scope}),nextSnapshotRevision:raw.nextSnapshotRevision,
        vehicles:Object.freeze(Array.from(seen,([vehicleId,vehicleEpoch])=>Object.freeze({vehicleId,vehicleEpoch})))});
      if(!await lockVehicles(q,caller,grant)||!await lockOwner(q,caller))return null;
      const membershipId=await fleetLeaseOwnerMembership(q,organizationId,caller.actorId,true);
      if(!membershipId)return null;
      const bound=await bindFleetLeasePublishedGrant(q,grant,(tx,p)=>policy.allowCurrentPublication(tx,caller,grant,p));
      if(!bound)return null;
      const x:Context={caller,command:frozen,grant,membershipId,oldManifest:bound.manifestDigest};
      if(!await live(q,x,grant.scope))return null;
      contexts.set(q,x);
      return {...bound,nextSnapshotRevision:grant.nextSnapshotRevision};
    },
    async verifiedDocuments(q,c,scope,rows){
      const x=get(q,c);
      if(!x||!sameScope(scope,x.grant.scope)||!await live(q,x,scope))return [];
      return policy.verifiedDocuments(q,x.caller,scope,rows);
    },
    async approveChange(q,c,scope,command){
      const x=get(q,c);
      return !!x&&sameScope(scope,x.grant.scope)&&sameCommand(x.command,command)&&
        await live(q,x,scope)&&await policy.approveLifecycle(q,x.caller,x.grant,x.command)===true;
    },
    async stillCurrent(q,c,scope){
      const x=get(q,c);
      if(!x)return false;
      const expected=sameScope(scope,x.grant.scope)&&!x.publishedManifest?x.oldManifest:
        sameScope(scope,nextScope(x))?x.publishedManifest:undefined;
      return !!expected&&await live(q,x,scope)&&await published(q,x,scope,expected)&&await live(q,x,scope);
    },
    async publish(q,c,previous,next,digest){
      const x=get(q,c);
      if(!x||x.publishedManifest||!sameScope(previous,x.grant.scope)||!sameScope(next,nextScope(x))||
        !hash(digest)||!await live(q,x,previous))return false;
      // C has already inserted its revision. Verify exact post-insert rows
      // against proposed digest before D performs independent approval/CAS.
      const rows=await readFleetLeaseContractRows(q,next);
      if(!Array.isArray(rows)||rows.length>5000||
        leaseContractManifestDigest(next,x.grant.vehicles,rows)!==digest)return false;
      if(await writer(q,x.caller,previous,next,digest)!==true)return false;
      x.publishedManifest=digest;
      return true;
    }
  };
}
