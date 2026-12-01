// Internal staged registry. Not connected to legacy routes or live permissions.
import type { Db, Queryable } from '../db/index.ts';
import { forbidden, notFound, conflict } from '../http/router.ts';
import { active, ids, lockAccounts, lockOrg, owner } from './fleetOrganizationInvitations.ts';

type Member={id:string;user_id:string;member_role:string;ended_at:Date|null};
async function mechanic(q:Queryable,org:string,id:string){
  const m=await q.one<Member>("select id,user_id,member_role,ended_at from fleet_organization_memberships where organization_id=$1 and id=$2 for update",[org,id]);
  if(!m||m.member_role!=='mechanic')throw notFound();
  return m;
}
async function creator(q:Queryable,org:string){
  return (await q.one<{created_by:string}>('select created_by from fleet_organizations where id=$1',[org]))!.created_by;
}
async function vehicleOwned(q:Queryable,vehicle:string,actor:string){
  return q.one('select id from vehicles where id=$1 and owner_id=$2 for share',[vehicle,actor]);
}

export class FleetOrganizationVehicleScope {
  constructor(private db:Db){}
  async grant(actor:string,org:string,membership:string,vehicle:string){
    ids(actor,org,membership,vehicle);
    return this.db.tx(async q=>{
      await lockOrg(q,org);
      const hint=await q.one<{user_id:string}>('select user_id from fleet_organization_memberships where organization_id=$1 and id=$2',[org,membership]);
      if(!hint)throw notFound();
      // Match legacy vehicle assignment and maintenance: lock vehicle before accounts.
      // Defer missing-vehicle error until the original authorization checks.
      const vehicleRow=await vehicleOwned(q,vehicle,actor);
      const accounts=await lockAccounts(q,actor,hint.user_id);
      await owner(q,org,accounts.get(actor));
      if(await creator(q,org)!==actor)throw forbidden();
      const m=await mechanic(q,org,membership);
      const target=accounts.get(m.user_id);
      if(m.ended_at||!active(target)||target.owner_id||target.roles.length!==1||!['client','driver'].includes(target.roles[0]))throw forbidden();
      if(!vehicleRow)throw notFound();
      const existing=await q.one<{id:string}>('select id from fleet_organization_vehicle_scopes where membership_id=$1 and vehicle_id=$2 and revoked_at is null and invalidated_at is null',[membership,vehicle]);
      if(existing)return {scopeId:existing.id,replayed:true};
      const row=(await q.one<{id:string}>(`insert into fleet_organization_vehicle_scopes(membership_id,vehicle_id,legacy_owner_id,granted_by)
        values ($1,$2,$3,$3) returning id`,[membership,vehicle,actor]))!;
      return {scopeId:row.id,replayed:false};
    });
  }
  async revoke(actor:string,org:string,scopeId:string){
    ids(actor,org,scopeId);
    return this.db.tx(async q=>{
      await lockOrg(q,org);
      const accounts=await lockAccounts(q,actor);
      await owner(q,org,accounts.get(actor));
      const s=await q.one<{id:string;revoked_at:Date|null;invalidated_at:Date|null;legacy_owner_id:string}>(`select s.id,s.revoked_at,s.invalidated_at,s.legacy_owner_id from fleet_organization_vehicle_scopes s
        join fleet_organization_memberships m on m.id=s.membership_id
        where s.id=$1 and m.organization_id=$2 for update of s`,[scopeId,org]);
      if(!s)throw notFound();
      if(s.legacy_owner_id!==actor||await creator(q,org)!==actor)throw forbidden();
      if(s.invalidated_at)return {revoked:false,invalidated:true};
      if(!s.revoked_at)await q.query('update fleet_organization_vehicle_scopes set revoked_at=clock_timestamp(),revoked_by=$2 where id=$1',[scopeId,actor]);
      return {revoked:true};
    });
  }
  async readTechnicalVehicle(actor:string,org:string,vehicle:string){
    return this.db.tx(q=>withMechanicVehicleAccess(q,actor,org,vehicle,async(_q,access)=>access.vehicle));
  }
}

export type MechanicVehicleAccess = Readonly<{
  actorId:string; organizationId:string; legacyOwnerId:string;
  membershipId:string; vehicleScopeId:string;
  vehicle:{id:string;brand:string;model:string|null;year:number|null};
}>;

// Same lock order as #345. The callback executes while access remains locked.
// Technical vehicle access alone is not a permission for other data.
export async function withMechanicVehicleAccess<T>(q:Queryable,actor:string,org:string,vehicle:string,
  run:(q:Queryable,access:MechanicVehicleAccess)=>Promise<T>):Promise<T>{
  ids(actor,org,vehicle);
  await lockOrg(q,org);
  const ownerId=await creator(q,org);
  const row=await q.one<{id:string;brand:string;model:string|null;year:number|null}>(
    'select id,brand,model,year from vehicles where id=$1 and owner_id=$2 for share',[vehicle,ownerId]);
  const accounts=await lockAccounts(q,actor,ownerId);
  const a=accounts.get(actor);
  if(!active(a)||a.owner_id||a.roles.length!==1||!['client','driver'].includes(a.roles[0]))throw forbidden();
  await owner(q,org,accounts.get(ownerId));
  const membership=await q.one<{id:string}>(
    "select id from fleet_organization_memberships where organization_id=$1 and user_id=$2 and member_role='mechanic' and ended_at is null for share",[org,actor]);
  if(!membership)throw forbidden();
  if(!row)throw conflict('vehicle_scope_changed');
  const scope=await q.one<{id:string}>(
    'select id from fleet_organization_vehicle_scopes where membership_id=$1 and vehicle_id=$2 and legacy_owner_id=$3 and revoked_at is null and invalidated_at is null for share',[membership.id,vehicle,ownerId]);
  if(!scope)throw forbidden();
  return run(q,{actorId:actor,organizationId:org,legacyOwnerId:ownerId,
    membershipId:membership.id,vehicleScopeId:scope.id,vehicle:row});
}
