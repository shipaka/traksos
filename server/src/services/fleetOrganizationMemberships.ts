// #345: staged membership registry only. Does not revoke legacy fleet access.
import type { Db } from '../db/index.ts';
import { bad, forbidden, notFound } from '../http/router.ts';
import { active, ids, lockAccounts, lockOrg, owner } from './fleetOrganizationInvitations.ts';

type Membership={id:string;user_id:string;member_role:string;ended_at:Date|null;ended_by:string|null};

export class FleetOrganizationMemberships {
  constructor(private db:Db){}
  async end(actor:string,org:string,membershipId:string,reason:string){
    ids(actor,org,membershipId);
    if(typeof reason!=='string'||reason.trim().length<1||reason.trim().length>500)throw bad('invalid_reason');
    return this.db.tx(async q=>{
      await lockOrg(q,org);
      const hint=await q.one<{user_id:string}>('select user_id from fleet_organization_memberships where id=$1 and organization_id=$2',[membershipId,org]);
      if(!hint)throw notFound();
      const accounts=await lockAccounts(q,actor,hint.user_id);
      if(actor===hint.user_id){
        if(!active(accounts.get(actor)))throw forbidden();
      }else{
        await owner(q,org,accounts.get(actor));
      }
      const m=await q.one<Membership>('select id,user_id,member_role,ended_at,ended_by from fleet_organization_memberships where id=$1 and organization_id=$2 for update',[membershipId,org]);
      if(!m||m.user_id!==hint.user_id)throw notFound();
      if(!['driver','mechanic','accountant'].includes(m.member_role))throw forbidden();
      if(m.ended_at)return {membershipId:m.id,endedAt:m.ended_at,replayed:true};
      const ended=(await q.one<{ended_at:Date}>(`update fleet_organization_memberships
        set ended_at=clock_timestamp(),ended_by=$2,end_reason=$3
        where id=$1 and ended_at is null returning ended_at`,[m.id,actor,reason.trim()]))!;
      await q.query(`update fleet_organization_invitations set revoked_at=clock_timestamp(),revoked_by=$3
        where organization_id=$1 and target_user_id=$2 and accepted_at is null and revoked_at is null`,
        [org,m.user_id,actor]);
      await q.query(`update fleet_organization_vehicle_scopes set revoked_at=clock_timestamp(),revoked_by=$2
        where membership_id=$1 and revoked_at is null and invalidated_at is null`,[m.id,actor]);
      return {membershipId:m.id,endedAt:ended.ended_at,replayed:false};
    });
  }
}
