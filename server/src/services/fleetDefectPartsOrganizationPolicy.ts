import {createHash} from 'node:crypto';
import {z} from 'zod';
import type {Queryable} from '../db/index.ts';
import type {FleetDefectPartsSessionAuthority} from './fleetDefectPartsSessionAuthority.ts';

type Policy=ConstructorParameters<typeof FleetDefectPartsSessionAuthority>[0];
type Scope=Parameters<Policy['check']>[1];
type Operation=Parameters<Policy['check']>[3];
const uuid=z.string().uuid().refine(v=>v===v.toLowerCase());
const binding=z.object({grant_id:uuid,owner_membership_id:uuid,
  actor_role:z.enum(['client','driver'])}).strict();
const decision=z.object({version:z.string().regex(/^[A-Za-z0-9_-]{1,160}$/),
  canRequestReview:z.boolean()}).strict();
const digest=(v:unknown)=>createHash('sha256').update(JSON.stringify(v)).digest('hex');

async function current(q:Queryable,s:Scope){
  // Read only inside the existing FleetDefectLiveReadAuthorizer transaction.
  // Its canonical organization/vehicle/accounts/membership/grant locks and
  // verified legal vehicle binding are mandatory; this query is not a replacement.
  const rows=await q.query(
    `select g.id as grant_id,om.id as owner_membership_id,a.roles[1] as actor_role
       from fleet_organizations o
       join fleet_organization_memberships m on m.organization_id=o.id
       join fleet_organization_vehicle_scopes vs on vs.membership_id=m.id
       join fleet_defect_read_grants g on g.vehicle_scope_id=vs.id
       join vehicles v on v.id=vs.vehicle_id
       join users a on a.id=m.user_id
       join users u on u.id=o.created_by
       join fleet_organization_memberships om on om.organization_id=o.id and om.user_id=u.id
      where o.id=$1 and m.id=$2 and vs.id=$3 and a.id=$4 and u.id=$5 and v.id=$6
        and m.member_role='mechanic' and m.ended_at is null
        and vs.legacy_owner_id=u.id and v.owner_id=u.id
        and vs.revoked_at is null and vs.invalidated_at is null
        and g.revoked_at is null
        and om.member_role='owner' and om.ended_at is null
        and a.status='active' and a.owner_id is null and a.deleted_at is null
        and a.delete_requested_at is null and a.admin_preview_until is null
        and a.roles in (array['client']::text[],array['driver']::text[])
        and u.status='active' and u.owner_id is null and u.deleted_at is null
        and u.delete_requested_at is null and u.admin_preview_until is null
        and u.roles=array['client']::text[]
      limit 2`,
    [s.organizationId,s.membershipId,s.vehicleScopeId,s.actorId,s.ownerId,s.vehicleId]);
  if(rows.length!==1)return null;
  const parsed=binding.safeParse(rows[0]);
  return parsed.success?parsed.data:null;
}

// An organization read grant is only a prerequisite. The independent
// operation-specific policy is required even for preview and receipt.
export class FleetDefectPartsOrganizationPolicy implements Policy{
  constructor(private readonly policy:Policy){}
  async check(q:Queryable,s:Scope,sessionHash:string,op:Operation){
    if(!/^[a-f0-9]{64}$/.test(sessionHash)||!['read','append','receipt'].includes(op)||
       s.actorId===s.ownerId)return null;
    const before=await current(q,s);if(!before)return null;
    const permitted=decision.safeParse(await this.policy.check(q,s,sessionHash,op));
    if(!permitted.success||op==='append'&&!permitted.data.canRequestReview)return null;
    const after=await current(q,s);
    if(!after||JSON.stringify(before)!==JSON.stringify(after))return null;
    return {version:digest(['defect-parts-org-v1',s.organizationId,s.membershipId,s.vehicleScopeId,
      s.actorId,s.ownerId,s.vehicleId,after,op,permitted.data.version]),
      canRequestReview:permitted.data.canRequestReview};
  }
  evidence(s:Scope,bearer:string){return this.policy.evidence(s,bearer);}
  canonicalDemand(q:Queryable,s:Scope){return this.policy.canonicalDemand(q,s);}
}
