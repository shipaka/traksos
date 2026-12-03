import {createHash} from 'node:crypto';
import {z} from 'zod';
import type {Queryable} from '../db/index.ts';
import {forbidden,conflict,type AuthUser} from '../http/router.ts';
import type {DefectDeadlineAuthority,DefectDeadlineSource} from './fleetDefectDeadlineReport.ts';
const id=z.string().uuid().regex(/^[a-f0-9-]+$/);
const epoch=z.string().regex(/^[A-Za-z0-9_:-]{1,160}$/);
const scopeSchema=z.object({organizationId:id,audience:z.enum(['owner','mechanic'])}).strict();
type Scope=z.infer<typeof scopeSchema>;
const vehicle=z.object({vehicleId:id,scopeId:id.nullable()}).strict();
const cohortSchema=z.object({actorId:id,organizationId:id,audience:z.enum(['owner','mechanic']),
  membershipId:id,ownerMembershipId:id,ownerId:id,vehicles:z.array(vehicle).max(5000)}).strict();
type Cohort=z.infer<typeof cohortSchema>;
const grantSchema=cohortSchema.extend({sessionEpoch:epoch,grantEpoch:epoch,
  vehicles:z.array(vehicle.extend({ownershipEpoch:epoch,defectReadEpoch:epoch})).max(5000)}).strict();
// Independent live provider: explicit full defect-registry read permission
// for this exact actor, membership and every vehicle in the cohort. It must
// certify non-reusable grant-local ownership/read epochs. The session wrapper
// independently binds the actual bearer row to the provider generation.
// A vehicle scope or a successful sign-in alone is insufficient.
export interface DefectDeadlineGrantProvider {
  read(q:Queryable,actor:AuthUser,cohort:Readonly<Cohort>):Promise<unknown>;
}
const sorted=<T extends {vehicleId:string}>(rows:readonly T[])=>[...rows].sort((a,b)=>a.vehicleId.localeCompare(b.vehicleId));
function validCohort(c:Cohort){
  return new Set(c.vehicles.map(v=>v.vehicleId)).size===c.vehicles.length&&
    c.vehicles.every(v=>c.audience==='owner'?v.scopeId===null:v.scopeId!==null)&&
    (c.audience!=='owner'||(c.actorId===c.ownerId&&c.membershipId===c.ownerMembershipId));
}
const identity=(c:Cohort)=>JSON.stringify([c.actorId,c.organizationId,c.audience,c.membershipId,c.ownerMembershipId,c.ownerId,
  sorted(c.vehicles).map(v=>[v.vehicleId,v.scopeId])]);

// Read-only #441 scope evidence. Match current staff pilot restrictions;
// never use a legacy driver relation as a grant or return private labels.
// More than 5000 vehicles fails closed instead of certifying a partial scope.
export async function readDefectDeadlineCohort(q:Queryable,actor:AuthUser,raw:Scope):Promise<Cohort>{
  const s=scopeSchema.safeParse(raw);
  if(!s.success||actor.status!=='active'||!id.safeParse(actor.id).success)throw forbidden();
  const scope=s.data;
  const row=await q.one<unknown>(`
    with access as (
      select m.id as membership_id,own.id as owner_membership_id,o.created_by as owner_id
      from fleet_organizations o
      join fleet_organization_memberships m on m.organization_id=o.id and m.user_id=$1
        and m.member_role=$3 and m.ended_at is null
      join users a on a.id=m.user_id
      join users u on u.id=o.created_by
      join fleet_organization_memberships own on own.organization_id=o.id
        and own.user_id=u.id and own.member_role='owner' and own.ended_at is null
      where o.id=$2
        and a.status='active' and a.deleted_at is null and a.delete_requested_at is null
        and a.admin_preview_until is null and a.owner_id is null
        and (($3='owner' and a.id=o.created_by and a.roles=array['client']::text[])
          or ($3='mechanic' and a.roles in (array['client']::text[],array['driver']::text[])))
        and u.status='active' and u.deleted_at is null and u.delete_requested_at is null
        and u.admin_preview_until is null and u.owner_id is null and u.roles=array['client']::text[]
        and (select count(*) from fleet_organizations sibling
          join fleet_organization_memberships sm on sm.organization_id=sibling.id
            and sm.user_id=u.id and sm.member_role='owner' and sm.ended_at is null
          where sibling.created_by=u.id)=1
    ), page as (
      select v.id as "vehicleId",s.id as "scopeId"
      from access a join vehicles v on v.owner_id=a.owner_id
      left join fleet_organization_vehicle_scopes s on $3='mechanic'
        and s.membership_id=a.membership_id and s.vehicle_id=v.id
        and s.legacy_owner_id=a.owner_id and s.revoked_at is null and s.invalidated_at is null
      where $3='owner' or s.id is not null
      order by v.id limit 5001
    )
    select $1::uuid as "actorId",$2::uuid as "organizationId",$3::text as audience,
      a.membership_id as "membershipId",a.owner_membership_id as "ownerMembershipId",a.owner_id as "ownerId",
      coalesce((select jsonb_agg(to_jsonb(p) order by p."vehicleId") from page p),'[]'::jsonb) as vehicles
    from access a
    `,[actor.id,scope.organizationId,scope.audience]);
  const p=cohortSchema.safeParse(row);
  if(!p.success||!validCohort(p.data)||p.data.actorId!==actor.id||
    p.data.organizationId!==scope.organizationId||p.data.audience!==scope.audience)throw forbidden();
  return {...p.data,vehicles:sorted(p.data.vehicles)};
}
export class FleetDefectDeadlineAuthority implements DefectDeadlineAuthority {
  constructor(private readonly grants:DefectDeadlineGrantProvider){}
  async authorized(q:Queryable,actor:AuthUser,scope:Scope){
    const c=await readDefectDeadlineCohort(q,actor,scope);
    // Give provider a copy; reject any response whose scope differs.
    const original=identity(c);
    const p=grantSchema.safeParse(await this.grants.read(q,actor,{...c,vehicles:c.vehicles.map(v=>({...v}))}));
    if(!p.success||!validCohort(p.data)||identity(p.data)!==original)throw forbidden();
    const g=p.data;
    const scopeStamp=createHash('sha256').update(JSON.stringify([original,g.sessionEpoch,g.grantEpoch,
      sorted(g.vehicles).map(v=>[v.vehicleId,v.scopeId,v.ownershipEpoch,v.defectReadEpoch])])).digest('hex');
    return {cohort:c,proof:{actorId:actor.id,organizationId:scope.organizationId,audience:scope.audience,scopeStamp}};
  }
  async read(q:Queryable,actor:AuthUser,scope:Scope){return (await this.authorized(q,actor,scope)).proof;}
}
// Reuse the canonical #342 full snapshot source. Compare the full set of
// vehicles, not the truncated display queue; reject missing/extra cohorts.
export function bindDefectDeadlineSource(source:DefectDeadlineSource,authority:FleetDefectDeadlineAuthority):DefectDeadlineSource{
  return {async read(q,actor,request,now){
    const scope={organizationId:request.organizationId,audience:request.audience};
    const {cohort}=await authority.authorized(q,actor,scope);
    const result=await source.read(q,actor,request,now);
    const s=result.snapshot,v=s.vehicles;
    if(result.authorizedAudience!==scope.audience||s.organizationId!==scope.organizationId||s.audience!==scope.audience)throw forbidden();
    if(!v||v.complete!==true||!Array.isArray(v.items)||v.items.length!==cohort.vehicles.length||
      JSON.stringify(sorted(v.items).map(x=>x.vehicleId))!==JSON.stringify(cohort.vehicles.map(x=>x.vehicleId)))
      throw conflict('defect_deadline_cohort_changed');
    return result;
  }};
}
