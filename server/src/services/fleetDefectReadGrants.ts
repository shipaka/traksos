import type { Db, Queryable } from '../db/index.ts';
import { forbidden, notFound } from '../http/router.ts';
import { ids, lockOrg, lockAccounts, owner } from './fleetOrganizationInvitations.ts';
import { withMechanicVehicleAccess, type MechanicVehicleAccess } from './fleetOrganizationVehicleScope.ts';
import type { DefectOrganizationAuthorizer, DefectOrganizationGrant,
  DefectOrganizationRequest } from './fleetOrganizationDefectRead.ts';

// Approved canonical binding must run inside the same transaction, locking
// the relevant records. No default implementation; legacy owner match is insufficient.
export type VerifiedDefectVehicleBinding = (q:Queryable,access:MechanicVehicleAccess)=>Promise<boolean>;
async function verify(q:Queryable,a:MechanicVehicleAccess,p:VerifiedDefectVehicleBinding){
  if(await p(q,a)!==true)throw forbidden('Организационная принадлежность ТС не подтверждена');
}
function norm(s:string){ids(s);return s.toLowerCase();}

export class FleetDefectReadGrants {
  constructor(private readonly db:Db,private readonly binding:VerifiedDefectVehicleBinding){}
  async grant(rawActor:string,rawOrg:string,rawScope:string){
    const actor=norm(rawActor),org=norm(rawOrg),scope=norm(rawScope);
    return this.db.tx(async q=>{
      await lockOrg(q,org);
      const hint=await q.one<{user_id:string;vehicle_id:string}>(`
        select m.user_id,s.vehicle_id from fleet_organization_vehicle_scopes s
        join fleet_organization_memberships m on m.id=s.membership_id
        where s.id=$1 and m.organization_id=$2`,[scope,org]);
      if(!hint)throw notFound();
      return withMechanicVehicleAccess(q,hint.user_id,org,hint.vehicle_id,async(tx,a)=>{
        if(a.legacyOwnerId!==actor||a.vehicleScopeId!==scope)throw forbidden();
        await verify(tx,a,this.binding);
        const existing=await tx.one<{id:string}>(
          'select id from fleet_defect_read_grants where vehicle_scope_id=$1 and revoked_at is null',[scope]);
        if(existing)return {grantId:existing.id,replayed:true};
        const row=await tx.one<{id:string}>(
          'insert into fleet_defect_read_grants(vehicle_scope_id,granted_by) values($1,$2) returning id',[scope,actor]);
        if(!row)throw new Error('grant missing');
        await tx.query('insert into audit_log(actor_id,action,target,data) values($1,$2,$3,$4)',
          [actor,'fleet.defect_read.granted',row.id,{organizationId:org,vehicleScopeId:scope}]);
        return {grantId:row.id,replayed:false};
      });
    });
  }
  async revoke(rawActor:string,rawOrg:string,rawGrant:string){
    const actor=norm(rawActor),org=norm(rawOrg),grant=norm(rawGrant);
    return this.db.tx(async q=>{
      await lockOrg(q,org);
      const accounts=await lockAccounts(q,actor);
      await owner(q,org,accounts.get(actor));
      const row=await q.one<{id:string;revoked_at:Date|null;legacy_owner_id:string;created_by:string}>(`
        select g.id,g.revoked_at,s.legacy_owner_id,o.created_by
        from fleet_defect_read_grants g
        join fleet_organization_vehicle_scopes s on s.id=g.vehicle_scope_id
        join fleet_organization_memberships m on m.id=s.membership_id
        join fleet_organizations o on o.id=m.organization_id
        where g.id=$1 and o.id=$2 for update of g`,[grant,org]);
      if(!row)throw notFound();
      if(row.created_by!==actor||row.legacy_owner_id!==actor)throw forbidden();
      if(row.revoked_at)return {revoked:true,replayed:true};
      await q.query('update fleet_defect_read_grants set revoked_at=greatest(clock_timestamp(),granted_at),revoked_by=$2 where id=$1',[grant,actor]);
      await q.query('insert into audit_log(actor_id,action,target,data) values($1,$2,$3,$4)',
        [actor,'fleet.defect_read.revoked',grant,{organizationId:org}]);
      return {revoked:true,replayed:false};
    });
  }
}

export class FleetDefectLiveReadAuthorizer implements DefectOrganizationAuthorizer {
  constructor(private readonly db:Db,private readonly binding:VerifiedDefectVehicleBinding){}
  async withAccess<T>(request:DefectOrganizationRequest,
      read:(q:Queryable,grant:DefectOrganizationGrant)=>Promise<T>):Promise<T>{
    if(request.actor.status!=='active'||request.actor.owner_id||
        request.actor.roles.length!==1||!['client','driver'].includes(request.actor.roles[0]))throw forbidden();
    const actor=norm(request.actor.id),org=norm(request.organizationId),vehicle=norm(request.vehicleId);
    return this.db.tx(q=>withMechanicVehicleAccess(q,actor,org,vehicle,async(tx,a)=>{
      await verify(tx,a,this.binding);
      const capability=await tx.one(
        'select id from fleet_defect_read_grants where vehicle_scope_id=$1 and revoked_at is null for share',
        [a.vehicleScopeId]);
      if(!capability)throw forbidden('Нет права просмотра дефектных ведомостей');
      return read(tx,{actorId:actor,organizationId:org,vehicleId:vehicle,
        legacyOwnerId:a.legacyOwnerId,membershipId:a.membershipId,
        vehicleScopeId:a.vehicleScopeId,canReadDefectSheets:true});
    }));
  }
}
