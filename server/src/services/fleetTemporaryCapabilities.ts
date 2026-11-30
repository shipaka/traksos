import type {Db,Queryable} from '../db/index.ts';
import {bad,conflict,forbidden,notFound,type AuthUser} from '../http/router.ts';
import {config} from '../config.ts';
import {active,ids,lockAccounts,lockOrg,owner} from './fleetOrganizationInvitations.ts';

type ScopeRow={id:string;membership_id:string;vehicle_id:string;legacy_owner_id:string;
  user_id:string;member_role:string;ended_at:Date|null;revoked_at:Date|null;invalidated_at:Date|null};
type GrantRow={id:string;vehicle_scope_id:string;capability:string;duration_seconds:number;reason:string;
  granted_at:Date;expires_at:Date;revoked_at:Date|null};
const capability='maintenance_dates_read';
function reasonText(value:string){
  if(typeof value!=='string'||value.trim().length<10||value.trim().length>500)throw bad('invalid_reason');
  return value.trim();
}
function actorId(actor:AuthUser){
  if(config.sandboxInstance||!actor||actor.status!=='active')throw forbidden();
  ids(actor.id);return actor.id;
}
async function creator(q:Queryable,org:string){
  const r=await q.one<{created_by:string}>('select created_by from fleet_organizations where id=$1',[org]);
  if(!r)throw notFound();return r.created_by;
}
const scopeSelect=`select s.id,s.membership_id,s.vehicle_id,s.legacy_owner_id,m.user_id,m.member_role,
  m.ended_at,s.revoked_at,s.invalidated_at from fleet_organization_vehicle_scopes s
  join fleet_organization_memberships m on m.id=s.membership_id where m.organization_id=$1 and s.id=$2`;
async function currentScope(q:Queryable,org:string,scopeId:string){
  const row=await q.one<ScopeRow>(scopeSelect+' for share of s,m',[org,scopeId]);
  if(!row||row.member_role!=='mechanic'||row.ended_at||row.revoked_at||row.invalidated_at)throw forbidden();
  return row;
}
async function audit(q:Queryable,actor:string,action:string,target:string,data:object){
  await q.query('insert into audit_log(actor_id,action,target,data) values ($1,$2,$3,$4)',
    [actor,action,target,data]);
}
const columns='id,vehicle_scope_id,capability,duration_seconds,reason,granted_at,expires_at,revoked_at';
function publicGrant(g:GrantRow){return {id:g.id,scopeId:g.vehicle_scope_id,capability:g.capability,
  grantedAt:g.granted_at,expiresAt:g.expires_at,revokedAt:g.revoked_at};}

/** Internal staged extension. The only proposed extra right is reading
 * current owner-confirmed maintenance/inspection dates on one vehicle.
 * No global roles, financial data, writes, invitations or delegated issuance.
 */
export class FleetTemporaryCapabilities {
  constructor(private db:Db){}
  async grant(actor:AuthUser,org:string,scopeId:string,requestKey:string,requestedCapability:string,seconds:number,reason:string){
    const who=actorId(actor);ids(org,scopeId,requestKey);
    const why=reasonText(reason);
    if(requestedCapability!==capability||!Number.isSafeInteger(seconds)||seconds<60||seconds>2592000)
      throw bad('invalid_temporary_capability');
    return this.db.tx(async q=>{
      await lockOrg(q,org);
      const own=await creator(q,org);
      const hint=await q.one<ScopeRow>(scopeSelect,[org,scopeId]);
      if(!hint||own!==who||hint.user_id===who)throw forbidden();
      // Same order as current vehicle scope code: organization, vehicle,
      // accounts, membership/scope, then supplemental grant.
      const vehicle=await q.one('select id from vehicles where id=$1 and owner_id=$2 for share',[hint.vehicle_id,who]);
      const accounts=await lockAccounts(q,who,hint.user_id);
      await owner(q,org,accounts.get(who));
      const target=accounts.get(hint.user_id);
      if(!vehicle||!active(target)||target.owner_id||target.roles.length!==1||!['client','driver'].includes(target.roles[0]))throw forbidden();
      const scope=await currentScope(q,org,scopeId);
      if(scope.legacy_owner_id!==who||scope.user_id!==hint.user_id||scope.vehicle_id!==hint.vehicle_id)throw forbidden();
      const existing=await q.one<GrantRow>(`select ${columns} from fleet_temporary_capabilities
        where granted_by=$1 and request_key=$2 for share`,[who,requestKey]);
      if(existing){
        if(existing.vehicle_scope_id!==scopeId||existing.capability!==capability||
          existing.duration_seconds!==seconds||existing.reason!==why)throw conflict('temporary_grant_replay_mismatch');
        // Retry never renews expiry, even for an expired/revoked grant.
        return {...publicGrant(existing),replayed:true};
      }
      if(await q.one(`select id from fleet_temporary_capabilities where vehicle_scope_id=$1 and capability=$2
        and revoked_at is null and expires_at>clock_timestamp() limit 1`,[scopeId,capability]))
        throw conflict('temporary_capability_already_active');
      const g=await q.one<GrantRow>(`with stamp as (select clock_timestamp() as at)
        insert into fleet_temporary_capabilities(vehicle_scope_id,capability,granted_by,request_key,duration_seconds,reason,granted_at,expires_at)
        select $1,$2,$3,$4,$5,$6,at,at+$5::integer*interval '1 second' from stamp returning ${columns}`,
        [scopeId,capability,who,requestKey,seconds,why]);
      if(!g)throw Error('Temporary grant insert failed');
      await audit(q,who,'fleet.temporary_capability_granted',g.id,{org,scopeId,capability});
      return {...publicGrant(g),replayed:false};
    });
  }
  async revoke(actor:AuthUser,org:string,grantId:string,reason:string){
    const who=actorId(actor);ids(org,grantId);const why=reasonText(reason);
    return this.db.tx(async q=>{
      await lockOrg(q,org);
      const own=await creator(q,org);
      const accounts=await lockAccounts(q,who);
      await owner(q,org,accounts.get(who));
      if(own!==who)throw forbidden();
      const g=await q.one<GrantRow>(`select t.id,t.vehicle_scope_id,t.capability,t.duration_seconds,t.reason,t.granted_at,t.expires_at,t.revoked_at
        from fleet_temporary_capabilities t join fleet_organization_vehicle_scopes s on s.id=t.vehicle_scope_id
        join fleet_organization_memberships m on m.id=s.membership_id where t.id=$1 and m.organization_id=$2
        and t.granted_by=$3 for update of t`,[grantId,org,who]);
      if(!g)throw notFound();
      if(g.revoked_at)return {...publicGrant(g),replayed:true};
      const changed=await q.one<GrantRow>(`update fleet_temporary_capabilities set revoked_at=greatest(clock_timestamp(),granted_at),
        revoked_by=$2,revoke_reason=$3 where id=$1 and revoked_at is null returning ${columns}`,[grantId,who,why]);
      if(!changed)throw conflict('temporary_capability_changed');
      await audit(q,who,'fleet.temporary_capability_revoked',grantId,{org});
      return {...publicGrant(changed),replayed:false};
    });
  }
  async readMaintenanceDates(actor:AuthUser,org:string,vehicleId:string){
    const who=actorId(actor);ids(org,vehicleId);
    return this.db.tx(async q=>{
      await lockOrg(q,org);
      const own=await creator(q,org);
      const vehicle=await q.one('select id from vehicles where id=$1 and owner_id=$2 for share',[vehicleId,own]);
      const accounts=await lockAccounts(q,who,own);
      await owner(q,org,accounts.get(own));
      const employee=accounts.get(who);
      if(!vehicle||who===own||!active(employee)||employee.owner_id||employee.roles.length!==1||
        !['client','driver'].includes(employee.roles[0]))throw forbidden();
      const s=await q.one<ScopeRow>(`select s.id,s.membership_id,s.vehicle_id,s.legacy_owner_id,m.user_id,m.member_role,
        m.ended_at,s.revoked_at,s.invalidated_at from fleet_organization_vehicle_scopes s
        join fleet_organization_memberships m on m.id=s.membership_id
        where m.organization_id=$1 and m.user_id=$2 and m.member_role='mechanic' and m.ended_at is null
        and s.vehicle_id=$3 and s.legacy_owner_id=$4 and s.revoked_at is null and s.invalidated_at is null
        for share of s,m`,[org,who,vehicleId,own]);
      if(!s)throw forbidden();
      // Check the database clock at the actual narrow data read, not at login
      // or before waiting for a lock. No cached authorization boolean.
      const result=await q.one<{grantId:string;maintenanceDue:string|null;inspectionDue:string|null}>(`
        select t.id as "grantId",
          (select to_char(r.due_on,'YYYY-MM-DD') from fleet_maintenance_date_revisions r
            where r.owner_id=$2 and r.vehicle_id=$3 and r.kind='maintenance' and r.invalidated_at is null
            order by r.id desc limit 1) as "maintenanceDue",
          (select to_char(r.due_on,'YYYY-MM-DD') from fleet_maintenance_date_revisions r
            where r.owner_id=$2 and r.vehicle_id=$3 and r.kind='inspection' and r.invalidated_at is null
            order by r.id desc limit 1) as "inspectionDue"
        from fleet_temporary_capabilities t where t.vehicle_scope_id=$1 and t.capability=$4
          and t.granted_by=$2 and t.revoked_at is null and t.granted_at<=clock_timestamp()
          and t.expires_at>clock_timestamp() order by t.granted_at desc limit 1 for share of t`,
        [s.id,own,vehicleId,capability]);
      if(!result)throw forbidden();
      await audit(q,who,'fleet.temporary_capability_used',result.grantId,{org,scopeId:s.id,capability});
      return {vehicleId,maintenanceDue:result.maintenanceDue,inspectionDue:result.inspectionDue};
    });
  }
}
