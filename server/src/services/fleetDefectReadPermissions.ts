// Candidate real transactional adapter. No HTTP mount or default permission.
// Organization ownership cutover, defect writer and disclosure review remain gated.
import type {Db,Queryable} from '../db/index.ts';
import {forbidden,notFound} from '../http/router.ts';
import {active,ids,lockAccounts,lockOrg,owner} from './fleetOrganizationInvitations.ts';
import {withMechanicVehicleAccess} from './fleetOrganizationVehicleScope.ts';
import type {DefectOrganizationAuthorizer,DefectOrganizationGrant,DefectOrganizationRequest} from './fleetOrganizationDefectRead.ts';

async function oneOrg(q:Queryable,ownerId:string){
  if(!await q.one(`select o.created_by from fleet_organizations o
    join fleet_organization_memberships m on m.organization_id=o.id and m.user_id=$1
      and m.member_role='owner' and m.ended_at is null
    where o.created_by=$1 group by o.created_by having count(*)=1`,[ownerId]))throw forbidden();
}
export class FleetDefectReadPermissions implements DefectOrganizationAuthorizer{
  constructor(private readonly db:Db){}
  async set(actor:string,org:string,scopeId:string,enabled:boolean){
    ids(actor,org,scopeId);
    if(this.db.driver!=='pg')throw forbidden();
    return this.db.tx(async q=>{
      await lockOrg(q,org);
      const hint=await q.one<{vehicle_id:string;user_id:string}>(`select s.vehicle_id,m.user_id
        from fleet_organization_vehicle_scopes s join fleet_organization_memberships m on m.id=s.membership_id
        where s.id=$1 and m.organization_id=$2`,[scopeId,org]);
      if(!hint)throw notFound();
      const vehicle=await q.one('select id from vehicles where id=$1 and owner_id=$2 for share',[hint.vehicle_id,actor]);
      const accounts=await lockAccounts(q,actor,hint.user_id);
      await owner(q,org,accounts.get(actor));await oneOrg(q,actor);
      if(!await q.one('select id from fleet_organizations where id=$1 and created_by=$2',[org,actor]))throw forbidden();
      const scope=await q.one<{id:string;ended_at:Date|null;revoked_at:Date|null;invalidated_at:Date|null}>(`
        select s.id,m.ended_at,s.revoked_at,s.invalidated_at from fleet_organization_vehicle_scopes s
        join fleet_organization_memberships m on m.id=s.membership_id
        where s.id=$1 and m.organization_id=$2 and m.member_role='mechanic' and m.user_id=$3
          and s.legacy_owner_id=$4 and s.vehicle_id=$5 for update of s,m`,
        [scopeId,org,hint.user_id,actor,hint.vehicle_id]);
      if(!scope)throw forbidden();
      const current=await q.one<{id:string;organization_period_id:string|null}>('select id,organization_period_id from fleet_defect_read_permissions where vehicle_scope_id=$1 and owner_id=$2 and revoked_at is null for update',[scopeId,actor]);
      if(enabled){
        const target=accounts.get(hint.user_id);
        if(!vehicle||scope.ended_at||scope.revoked_at||scope.invalidated_at||!active(target)||target.owner_id||target.roles.length!==1||!['client','driver'].includes(target.roles[0]))throw forbidden();
        const period=await q.one<{id:string}>(`select p.id from fleet_defect_organization_periods p
          join fleet_organization_memberships m on m.id=p.owner_membership_id and m.organization_id=p.organization_id
            and m.user_id=p.owner_id and m.member_role='owner' and m.ended_at is null
          where p.organization_id=$1 and p.owner_id=$2 and p.vehicle_id=$3 and p.invalidated_at is null
            and p.started_at<=clock_timestamp() for share of p`,[org,actor,hint.vehicle_id]);
        if(!period)throw forbidden();
        if(current?.organization_period_id===period.id)return {enabled:true,id:current.id};
        if(current){
          await q.query('update fleet_defect_read_permissions set revoked_at=greatest(clock_timestamp(),granted_at),revoked_by=$2 where id=$1',[current.id,actor]);
          await q.query('insert into audit_log(actor_id,action,target,data) values($1,$2,$3,$4)',[actor,'fleet.defect_read_revoked',current.id,{scopeId,reason:'period_changed'}]);
        }
        const row=await q.one<{id:string}>('insert into fleet_defect_read_permissions(vehicle_scope_id,owner_id,organization_period_id) values($1,$2,$3) returning id',[scopeId,actor,period.id]);
        if(!row)throw Error('missing permission');
        await q.query('insert into audit_log(actor_id,action,target,data) values($1,$2,$3,$4)',[actor,'fleet.defect_read_granted',row.id,{scopeId}]);
        return {enabled:true,id:row.id};
      }
      if(current){
        await q.query('update fleet_defect_read_permissions set revoked_at=greatest(clock_timestamp(),granted_at),revoked_by=$2 where id=$1',[current.id,actor]);
        await q.query('insert into audit_log(actor_id,action,target,data) values($1,$2,$3,$4)',[actor,'fleet.defect_read_revoked',current.id,{scopeId}]);
      }
      return {enabled:false,id:current?.id??null};
    });
  }
  async withAccess<T>(request:DefectOrganizationRequest,read:(q:Queryable,grant:DefectOrganizationGrant)=>Promise<T>){
    if(this.db.driver!=='pg'||request.actor.status!=='active')throw forbidden();
    return this.db.tx(q=>withMechanicVehicleAccess(q,request.actor.id,request.organizationId,request.vehicleId,async(tx,a)=>{
      await oneOrg(tx,a.legacyOwnerId);
      const capability=await tx.one<{not_before:string;period_id:string}>(`
        select ep.id as period_id,to_char(greatest(p.granted_at,s.granted_at,ep.started_at) at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as not_before
        from fleet_defect_read_permissions p join fleet_organization_vehicle_scopes s on s.id=p.vehicle_scope_id
        join fleet_defect_organization_periods ep on ep.id=p.organization_period_id and ep.owner_id=p.owner_id
          and ep.organization_id=$3 and ep.vehicle_id=$4 and ep.invalidated_at is null and ep.started_at<=clock_timestamp()
        join fleet_organization_memberships m on m.id=ep.owner_membership_id and m.organization_id=ep.organization_id
          and m.user_id=ep.owner_id and m.member_role='owner' and m.ended_at is null
        where p.vehicle_scope_id=$1 and p.owner_id=$2 and p.revoked_at is null
        for share of p,s,ep`,[a.vehicleScopeId,a.legacyOwnerId,a.organizationId,a.vehicle.id]);
      if(!capability)throw forbidden();
      return read(tx,{actorId:a.actorId,organizationId:a.organizationId,vehicleId:a.vehicle.id,legacyOwnerId:a.legacyOwnerId,
        membershipId:a.membershipId,vehicleScopeId:a.vehicleScopeId,organizationPeriodId:capability.period_id,canReadDefectSheets:true,notBefore:capability.not_before});
    }));
  }
}
