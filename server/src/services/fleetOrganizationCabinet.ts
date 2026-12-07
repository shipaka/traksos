// Internal read model; not a public route or fallback to legacy driver access.
import type { Queryable } from '../db/index.ts';
import { bad, forbidden } from '../http/router.ts';
import { ids } from './fleetOrganizationInvitations.ts';

type TechnicalVehicle={id:string;brand:string;model:string|null;year:number|null;scopeId:string};
type Page={authorized:boolean;vehicles:TechnicalVehicle[]};

export async function readFleetMechanicCabinet(q:Queryable,actor:string,org:string,limit:number,after:string|null=null){
  ids(actor,org);
  if(after!==null)ids(after);
  if(!Number.isSafeInteger(limit)||limit<1||limit>100)throw bad('invalid_limit');
  // One statement/snapshot; no reuse of a preliminary successful ACL read.
  // Only an explicit grant under the current membership and current owner
  // can yield a vehicle. Never return vehicle.*, payer/driver data or money.
  const result=await q.one<Page>(`
    with access as (
      select m.id as membership_id,o.created_by as owner_id
      from fleet_organization_memberships m
      join fleet_organizations o on o.id=m.organization_id
      join users a on a.id=m.user_id
      join users u on u.id=o.created_by
      join fleet_organization_memberships own on own.organization_id=o.id
        and own.user_id=u.id and own.member_role='owner' and own.ended_at is null
      where m.organization_id=$2 and m.user_id=$1 and m.member_role='mechanic' and m.ended_at is null
        and a.status='active' and a.deleted_at is null and a.delete_requested_at is null
        and a.admin_preview_until is null and a.owner_id is null
        and a.roles in (array['client']::text[],array['driver']::text[])
        and u.status='active' and u.deleted_at is null and u.delete_requested_at is null
        and u.admin_preview_until is null and u.owner_id is null and u.roles=array['client']::text[]
        and (select count(*) from fleet_organizations sibling join fleet_organization_memberships sm
          on sm.organization_id=sibling.id and sm.user_id=u.id and sm.member_role='owner' and sm.ended_at is null
          where sibling.created_by=u.id)=1
    ), page as (
      select v.id,v.brand,v.model,v.year,s.id as "scopeId" from access a
      join fleet_organization_vehicle_scopes s on s.membership_id=a.membership_id
        and s.legacy_owner_id=a.owner_id and s.revoked_at is null and s.invalidated_at is null
      join vehicles v on v.id=s.vehicle_id and v.owner_id=a.owner_id
      where ($3::uuid is null or v.id>$3::uuid)
      order by v.id limit $4
    )
    select exists(select 1 from access) as authorized,
      coalesce((select jsonb_agg(to_jsonb(p) order by p.id) from page p),'[]'::jsonb) as vehicles
    `,[actor,org,after,limit+1]);
  if(!result?.authorized)throw forbidden();
  const vehicles=result.vehicles.slice(0,limit);
  return {vehicles,nextCursor:result.vehicles.length>limit?vehicles[vehicles.length-1].id:null};
}
