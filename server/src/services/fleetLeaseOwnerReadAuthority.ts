import type {Queryable} from '../db/index.ts';
import type {LeaseCalendarSession,LeaseCalendarScope,LeaseCalendarAuthority} from './fleetLeaseCalendar.ts';
import {createFleetLeaseContractSnapshot,leaseContractManifestDigest,readFleetLeaseContractRows,
  type LeaseSnapshotGrant,type LeaseSnapshotSource} from './fleetLeaseContractSnapshot.ts';
import {bindFleetLeasePublishedGrant,type LeasePublication} from './fleetLeaseContractPublication.ts';

type OwnerGrant=Omit<LeaseSnapshotGrant,'manifestDigest'> & {ownerId:string;coverage:'complete'|'partial'};
export interface LeaseOwnerReadPolicy {
  // Select exact legal organization, irreversible authority/vehicle epochs
  // and complete authorized member list; never derive organization from owner_id.
  selectOwner(q:Queryable,caller:LeaseCalendarSession):Promise<OwnerGrant|null>;
  // Independent disclosure and exact published manifest approval, including
  // full membership, current legal-party/document rights and revocation.
  allowPublication(q:Queryable,caller:LeaseCalendarSession,grant:Readonly<OwnerGrant>,
    publication:Readonly<LeasePublication>):Promise<boolean>;
  verifiedDocuments:LeaseSnapshotSource['verifiedDocuments'];
}
const uuid=(v:unknown):v is string=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const id=(v:unknown):v is string=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(v);
const hash=(v:unknown):v is string=>typeof v==='string'&&/^[0-9a-f]{64}$/.test(v);
const sameScope=(a:LeaseCalendarScope,b:LeaseCalendarScope)=>!!a&&!!b&&a.organizationId===b.organizationId&&
  a.authorityEpoch===b.authorityEpoch&&a.snapshotRevision===b.snapshotRevision;

async function live(q:Queryable,c:LeaseCalendarSession):Promise<boolean>{
  if(!c||!uuid(c.actorId)||!hash(c.sessionHash))return false;
  const row=await q.one<{allowed:boolean}>(`
    select exists(select 1 from sessions s join users u on u.id=s.user_id
      where s.token_hash=$1 and s.user_id=$2::uuid and s.expires_at>clock_timestamp()
        and u.status='active' and u.deleted_at is null and u.delete_requested_at is null
        and u.admin_preview_until is null and u.owner_id is null
        and u.roles @> array['client']::text[]
        and not (u.roles && array['driver','admin','moderator']::text[])) as allowed
  `,[c.sessionHash,c.actorId]);
  return row?.allowed===true;
}

async function select(q:Queryable,c:LeaseCalendarSession,policy:LeaseOwnerReadPolicy):Promise<LeaseSnapshotGrant|null>{
  if(!await live(q,c))return null;
  const raw=await policy.selectOwner(q,c);
  if(!raw||raw.ownerId!==c.actorId||raw.coverage!=='complete'||!raw.scope||
    !id(raw.scope.organizationId)||!id(raw.scope.authorityEpoch)||!id(raw.scope.snapshotRevision)||
    !Array.isArray(raw.vehicles)||raw.vehicles.length>5000)return null;
  const members=new Map<string,string>();
  for(const v of raw.vehicles){
    if(!v||!uuid(v.vehicleId)||!id(v.vehicleEpoch)||members.has(v.vehicleId))return null;
    members.set(v.vehicleId,v.vehicleEpoch);
  }
  const scope=Object.freeze({...raw.scope});
  const vehicles=Object.freeze(Array.from(members,([vehicleId,vehicleEpoch])=>Object.freeze({vehicleId,vehicleEpoch})));
  const grant=Object.freeze({ownerId:c.actorId,coverage:'complete' as const,scope,vehicles});
  // Legacy ownership is an additional restriction, never legal-party proof.
  // Empty list still requires independent complete grant and publication.
  if(members.size){
    const owned=await q.query<{vehicle_id:string}>(
      "select id::text as vehicle_id from vehicles where owner_id=$1::uuid and id=any($2::uuid[]) limit 5001",
      [c.actorId,[...members.keys()]]);
    if(!Array.isArray(owned)||owned.length!==members.size)return null;
    const seen=new Set<string>();
    for(const row of owned){
      if(!row||!members.has(row.vehicle_id)||seen.has(row.vehicle_id))return null;
      seen.add(row.vehicle_id);
    }
  }
  const bound=await bindFleetLeasePublishedGrant(q,grant,(tx,p)=>policy.allowPublication(tx,c,grant,p));
  return bound&&await live(q,c)?bound:null;
}

/** Compose existing B/D adapters for the owner-only pilot. q must come
 * from the bounded PG read-only transaction of the calendar service.
 * No write ACL, document download, organization inference or HTTP route.
 */
export function createFleetLeaseOwnerReadAuthority(policy:LeaseOwnerReadPolicy):LeaseCalendarAuthority{
  const source:LeaseSnapshotSource={
    async select(q,c){
      try{return await select(q,Object.freeze({...c}),policy);}catch{return null;}
    },
    async verifiedDocuments(q,c,scope,rows){
      if(!await live(q,c))return [];
      return policy.verifiedDocuments(q,Object.freeze({...c}),Object.freeze({...scope}),rows);
    },
    async stillCurrent(q,c,scope){
      try{
        const caller=Object.freeze({...c});
        const grant=await select(q,caller,policy);
        if(!grant||!sameScope(grant.scope,scope))return false;
        // Recompute exact binding, including membership/epoch changes without
        // a new version. Independent publication policy must also recheck
        // document revocation and legal-party rights; hash alone is not proof.
        const rows=await readFleetLeaseContractRows(q,grant.scope);
        if(!Array.isArray(rows)||rows.length>5000||
          leaseContractManifestDigest(grant.scope,grant.vehicles,rows)!==grant.manifestDigest)return false;
        return await live(q,caller);
      }catch{return false;}
    }
  };
  return createFleetLeaseContractSnapshot(source);
}
