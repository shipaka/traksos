// #345: internal read-only inventory. NOT a backfill or authorization source.
// Never infer legal identity or invent a historical membership start date.
import type { Queryable } from '../db/index.ts';
import { bad } from '../http/router.ts';
import { ids } from './fleetOrganizationInvitations.ts';

type Row={
  user_id:string; as_owner:boolean; as_driver:boolean;
  active_account:boolean; owner_role:boolean; driver_role:boolean;
  has_owner_link:boolean; owned_count:number; linked_count:number;
  matching_count:number; missing_since:number; future_since:number;
  employer_eligible:boolean; employer_existing_registry:boolean;
  existing_registry:boolean;
};
type Finding={userId:string;ownerReasons:string[]|null;driverReasons:string[]|null;
  ownedVehicleCount:number;assignedVehicleCount:number;matchingAssignmentCount:number;
  missingAssignmentDateCount:number;futureAssignmentDateCount:number;existingRegistry:boolean};

export async function readFleetOrganizationPreflight(q:Queryable,limit:number,after:string|null=null){
  if(!Number.isSafeInteger(limit)||limit<1||limit>200)throw bad('invalid_limit');
  if(after!==null)ids(after);
  const rows=await q.query<Row>(`
    with candidate_roles as (
      select owner_id as id,true as own,false as drive from vehicles
      union all select owner_id,true,false from users where owner_id is not null
      union all select driver_id,false,true from vehicles where driver_id is not null
      union all select id,false,true from users where owner_id is not null
    ), page as (
      select id,bool_or(own) as as_owner,bool_or(drive) as as_driver
      from candidate_roles where ($1::uuid is null or id>$1::uuid)
      group by id order by id limit $2
    )
    select p.id as user_id,p.as_owner,p.as_driver,
      (u.status='active' and u.deleted_at is null and u.delete_requested_at is null and u.admin_preview_until is null) as active_account,
      (u.roles=array['client']::text[]) as owner_role,
      (u.roles=array['driver']::text[]) as driver_role,
      (u.owner_id is not null) as has_owner_link,
      own.n as owned_count,drv.n as linked_count,drv.matching as matching_count,
      drv.missing as missing_since,drv.future as future_since,
      coalesce(e.status='active' and e.deleted_at is null and e.delete_requested_at is null and e.admin_preview_until is null
        and e.roles=array['client']::text[] and e.owner_id is null,false) as employer_eligible,
      (exists(select 1 from fleet_organizations o where o.created_by=e.id)
        or exists(select 1 from fleet_organization_memberships m where m.user_id=e.id)) as employer_existing_registry,
      (exists(select 1 from fleet_organizations o where o.created_by=u.id)
        or exists(select 1 from fleet_organization_memberships m where m.user_id=u.id)) as existing_registry
    from page p join users u on u.id=p.id left join users e on e.id=u.owner_id
    cross join lateral (select count(*)::int n from vehicles v where v.owner_id=u.id) own
    cross join lateral (select count(*)::int n,
      count(*) filter(where v.owner_id=u.owner_id)::int matching,
      count(*) filter(where v.driver_since is null)::int missing,
      count(*) filter(where v.driver_since>statement_timestamp())::int future
      from vehicles v where v.driver_id=u.id) drv
    order by p.id`,[after,limit+1]);
  const findings:Finding[]=rows.slice(0,limit).map(r=>{
    const common:string[]=[];
    if(!r.active_account)common.push('inactive_or_preview_account');
    if(r.existing_registry)common.push('existing_registry_requires_review');
    if(r.as_owner&&r.as_driver)common.push('mixed_legacy_owner_driver');
    const ownerReasons=r.as_owner?[...common]:null;
    if(ownerReasons){
      if(!r.owner_role||r.has_owner_link)ownerReasons.push('owner_role_or_link_conflict');
      if(!r.owned_count)ownerReasons.push('no_owned_vehicle');
    }
    const driverReasons=r.as_driver?[...common]:null;
    if(driverReasons){
      if(!r.driver_role||r.owned_count)driverReasons.push('driver_role_or_ownership_conflict');
      if(!r.has_owner_link||!r.employer_eligible)driverReasons.push('missing_or_ineligible_employer');
      if(!r.linked_count)driverReasons.push('no_current_vehicle_link');
      if(r.linked_count>1)driverReasons.push('multiple_vehicle_links');
      if(r.linked_count!==r.matching_count)driverReasons.push('vehicle_employer_mismatch');
      if(r.missing_since||r.future_since)driverReasons.push('unknown_or_invalid_assignment_start');
      if(r.employer_existing_registry)driverReasons.push('employer_registry_requires_review');
    }
    return {userId:r.user_id,ownerReasons,driverReasons,ownedVehicleCount:r.owned_count,
      assignedVehicleCount:r.linked_count,matchingAssignmentCount:r.matching_count,
      missingAssignmentDateCount:r.missing_since,futureAssignmentDateCount:r.future_since,existingRegistry:r.existing_registry};
  });
  // Empty reasons mean only that these limited checks found no structural conflict.
  // Separate pages are independent snapshots. Legal proof, active work, retention,
  // consent and cutover remain prerequisites; no row is approved for migration.
  return {findings,nextCursor:rows.length>limit?findings[findings.length-1].userId:null,
    coverage:'legacy_links_only' as const,automaticMigrationAllowed:false as const};
}
