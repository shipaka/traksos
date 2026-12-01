import type {Queryable} from '../db/index.ts';
import {forbidden} from '../http/router.ts';
import type {AuthUser} from '../http/router.ts';
import type {ComponentScope} from '../domain/fleetComponentLifecycle.ts';
import {lockAccounts,owner} from './fleetOrganizationInvitations.ts';
export type TechnicalAudience='owner'|'mechanic';
export type TechnicalVehicleGrant=ComponentScope&{
  actorId:string;legacyOwnerId:string;membershipId:string;vehicleScopeId:string|null;audience:TechnicalAudience;
};
type Row=Omit<TechnicalVehicleGrant,'organizationId'|'vehicleId'|'actorId'|'audience'>;
const uuid=(v:unknown):v is string=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
export interface TechnicalOrganizationEpochAuthority{
  /** Must use authenticated current session and verified legal identity /
   * ownership epoch, not just membership or legacy vehicle.owner_id.
   * Check independently approved data permissions. A return to a previous
   * owner must not revive historical scope. Same supplied transaction. */
  vehicle(q:Queryable,actor:AuthUser,grant:TechnicalVehicleGrant):Promise<boolean>;
  organization(q:Queryable,actor:AuthUser,organizationId:string):Promise<boolean>;
  selectedOrganization(q:Queryable,actor:AuthUser):Promise<string|null>;
}
export class FleetTechnicalOrganizationAccess{
  constructor(private readonly epoch:TechnicalOrganizationEpochAuthority){}
  async require(q:Queryable,actor:AuthUser,s:ComponentScope,audience:TechnicalAudience):Promise<TechnicalVehicleGrant>{
    if(actor.status!=='active'||!uuid(actor.id)||!uuid(s.organizationId)||!uuid(s.vehicleId)||
      (audience!=='owner'&&audience!=='mechanic'))throw forbidden();
    const row=await q.one<Row>(`select o.created_by as "legacyOwnerId",m.id as "membershipId",g.id as "vehicleScopeId"
      from fleet_organizations o
      join fleet_organization_memberships m on m.organization_id=o.id and m.user_id=$1
        and m.member_role=$4 and m.ended_at is null
      join users a on a.id=m.user_id
      join users u on u.id=o.created_by
      join fleet_organization_memberships own on own.organization_id=o.id and own.user_id=u.id
        and own.member_role='owner' and own.ended_at is null
      join vehicles v on v.id=$3 and v.owner_id=o.created_by
      left join fleet_organization_vehicle_scopes g on $4='mechanic' and g.membership_id=m.id
        and g.vehicle_id=v.id and g.legacy_owner_id=o.created_by and g.revoked_at is null and g.invalidated_at is null
      where o.id=$2 and a.status='active' and a.deleted_at is null and a.delete_requested_at is null
        and a.admin_preview_until is null and a.owner_id is null
        and u.status='active' and u.deleted_at is null and u.delete_requested_at is null
        and u.admin_preview_until is null and u.owner_id is null and u.roles=array['client']::text[]
        and (($4='owner' and a.id=o.created_by and a.roles=array['client']::text[])
          or ($4='mechanic' and a.roles in (array['client']::text[],array['driver']::text[]) and g.id is not null))`,
      [actor.id,s.organizationId,s.vehicleId,audience]);
    if(!row||!uuid(row.legacyOwnerId)||!uuid(row.membershipId)||
      (audience==='owner'?(row.legacyOwnerId!==actor.id||row.vehicleScopeId!==null):!uuid(row.vehicleScopeId)))throw forbidden();
    const grant:TechnicalVehicleGrant={...s,actorId:actor.id,audience,...row};
    if(await this.epoch.vehicle(q,actor,grant)!==true)throw forbidden();
    return grant;
  }
  /** Caller already holds common organization row lock, then vehicle,
   * then sorted account locks (canonical #345 order). Never called from
   * read-only transaction. No authorization from the lock alone. */
  async requireOwnerWrite(q:Queryable,actor:AuthUser,s:ComponentScope){
    if(actor.status!=='active'||!uuid(actor.id)||!uuid(s.organizationId)||!uuid(s.vehicleId))throw forbidden();
    if(!await q.one('select id from vehicles where id=$1 and owner_id=$2 for share',[s.vehicleId,actor.id]))throw forbidden();
    const accounts=await lockAccounts(q,actor.id);
    await owner(q,s.organizationId,accounts.get(actor.id));
    return this.require(q,actor,s,'owner');
  }
  async selectedOwnerOrganization(q:Queryable,actor:AuthUser){
    if(actor.status!=='active'||!uuid(actor.id))throw forbidden();
    const org=await this.epoch.selectedOrganization(q,actor);
    if(!uuid(org))return null;
    return await this.verifyOwnerOrganization(q,actor,org)?org:null;
  }
  async verifyOwnerOrganization(q:Queryable,actor:AuthUser,org:string){
    if(actor.status!=='active'||!uuid(actor.id)||!uuid(org))return false;
    const row=await q.one<{id:string}>(`select o.id from fleet_organizations o
      join users u on u.id=o.created_by join fleet_organization_memberships m on m.organization_id=o.id
      and m.user_id=u.id and m.member_role='owner' and m.ended_at is null
      where o.id=$1 and u.id=$2 and u.status='active' and u.deleted_at is null and u.delete_requested_at is null
      and u.admin_preview_until is null and u.owner_id is null and u.roles=array['client']::text[]`,[org,actor.id]);
    return row?.id===org&&await this.epoch.organization(q,actor,org)===true;
  }
}
