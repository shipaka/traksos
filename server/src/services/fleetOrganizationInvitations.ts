// #345: internal staged registry, NOT connected to public API or live fleet ACL.
// Callers must supply a session-derived actor; legacy memberships are not migrated.
import type { Db, Queryable } from '../db/index.ts';
import { bad, conflict, forbidden, notFound } from '../http/router.ts';
type EmployeeRole='driver'|'mechanic'|'accountant';
type Account={id:string;roles:string[];status:string;owner_id:string|null;deleted_at:Date|null;delete_requested_at:Date|null;admin_preview_until:Date|null};
type Invite={id:string;organization_id:string;target_user_id:string;invited_by:string;member_role:EmployeeRole;accepted_membership_id:string|null;revoked_at:Date|null;expired:boolean};
const uuid=(s:string)=>/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s);
export function ids(...values:string[]){if(!values.every(uuid))throw bad('invalid_id');}
export function active(a:Account|undefined):a is Account{return !!a&&a.status==='active'&&!a.deleted_at&&!a.delete_requested_at&&!a.admin_preview_until;}
export async function lockOrg(q:Queryable,org:string){
  if(!await q.one('select id from fleet_organizations where id=$1 for update',[org]))throw notFound();
}
export async function lockAccounts(q:Queryable,...users:string[]){
  const rows=await q.query<Account>('select id,roles,status,owner_id,deleted_at,delete_requested_at,admin_preview_until from users where id=any($1::uuid[]) order by id for update',[users]);
  return new Map(rows.map(x=>[x.id,x]));
}
export async function owner(q:Queryable,org:string,a:Account|undefined){
  if(!active(a)||a.owner_id||a.roles.length!==1||a.roles[0]!=='client')throw forbidden();
  if(!await q.one("select id from fleet_organization_memberships where organization_id=$1 and user_id=$2 and member_role='owner' and ended_at is null for share",[org,a.id]))throw forbidden();
}
async function eligible(q:Queryable,a:Account|undefined){
  if(!active(a)||a.owner_id||a.roles.length!==1||!['client','driver'].includes(a.roles[0]))throw forbidden();
  // Until the explicit legacy cutover, do not invite an attached driver or garage owner.
  if(await q.one('select id from vehicles where driver_id=$1 or owner_id=$1 limit 1',[a.id]))throw conflict('legacy_fleet_link');
  if(await q.one('select id from fleet_organization_memberships where user_id=$1 and ended_at is null limit 1',[a.id]))throw conflict('current_membership');
}
async function invitation(q:Queryable,id:string,org:string){
  return q.one<Invite>('select *,expires_at<=clock_timestamp() as expired from fleet_organization_invitations where id=$1 and organization_id=$2 for update',[id,org]);
}

export class FleetOrganizationInvitations {
  constructor(private db:Db){}
  async create(actor:string,org:string,target:string,role:EmployeeRole,validForSeconds:number){
    ids(actor,org,target);
    if(actor===target||!['driver','mechanic','accountant'].includes(role)||!Number.isSafeInteger(validForSeconds)||validForSeconds<60||validForSeconds>604800)throw bad('invalid_invitation');
    return this.db.tx(async q=>{
      await lockOrg(q,org);
      const accounts=await lockAccounts(q,actor,target);
      await owner(q,org,accounts.get(actor));
      await eligible(q,accounts.get(target));
      return (await q.one<{id:string;expires_at:Date}>(`insert into fleet_organization_invitations
        (organization_id,target_user_id,invited_by,member_role,expires_at)
        values ($1,$2,$3,$4,clock_timestamp()+$5::integer*interval '1 second') returning id,expires_at`,
        [org,target,actor,role,validForSeconds]))!;
    });
  }
  async accept(actor:string,id:string){
    ids(actor,id);
    return this.db.tx(async q=>{
      const hint=await q.one<{organization_id:string}>('select organization_id from fleet_organization_invitations where id=$1 and target_user_id=$2',[id,actor]);
      if(!hint)throw notFound();
      await lockOrg(q,hint.organization_id);
      const i=await invitation(q,id,hint.organization_id);
      if(!i||i.target_user_id!==actor)throw notFound();
      const accounts=await lockAccounts(q,actor,i.invited_by);
      const a=accounts.get(actor);
      if(!active(a))throw forbidden();
      if(i.accepted_membership_id){
        const m=await q.one('select id from fleet_organization_memberships where id=$1 and user_id=$2 and organization_id=$3 and ended_at is null',[i.accepted_membership_id,actor,i.organization_id]);
        if(!m)throw conflict('membership_ended');
        return {membershipId:i.accepted_membership_id,replayed:true};
      }
      if(i.revoked_at||i.expired)throw conflict('invitation_inactive');
      await owner(q,i.organization_id,accounts.get(i.invited_by));
      await eligible(q,a);
      // A departure invalidates every invitation created before that departure,
      // including invitations from other organizations, without cross-org writes.
      if(await q.one(`select m.id from fleet_organization_memberships m
        join fleet_organization_invitations i on i.id=$2
        where m.user_id=$1 and m.ended_at>=i.created_at limit 1`,[actor,id]))
        throw conflict('invitation_stale');
      const m=(await q.one<{id:string}>(`insert into fleet_organization_memberships(organization_id,user_id,member_role,granted_by,started_at)
        values ($1,$2,$3,$4,clock_timestamp()) returning id`,[i.organization_id,actor,i.member_role,i.invited_by]))!;
      // Recheck expiry at the write, even if a lock was held for a long time.
      const done=await q.one(`with stamp as (select clock_timestamp() as at)
        update fleet_organization_invitations set accepted_at=stamp.at,accepted_membership_id=$2
        from stamp where id=$1 and stamp.at<expires_at returning id`,[id,m.id]);
      if(!done)throw conflict('invitation_inactive');
      await q.query(`update fleet_organization_invitations
        set revoked_at=clock_timestamp(),revoked_by=$3
        where organization_id=$1 and target_user_id=$2
          and accepted_at is null and revoked_at is null`,[i.organization_id,actor,i.invited_by]);
      return {membershipId:m.id,replayed:false};
    });
  }
  async revoke(actor:string,org:string,id:string){
    ids(actor,org,id);
    return this.db.tx(async q=>{
      await lockOrg(q,org);
      const accounts=await lockAccounts(q,actor);
      await owner(q,org,accounts.get(actor));
      const i=await invitation(q,id,org);
      if(!i)throw notFound();
      if(i.accepted_membership_id)throw conflict('already_accepted');
      if(!i.revoked_at)await q.query('update fleet_organization_invitations set revoked_at=clock_timestamp(),revoked_by=$2 where id=$1',[id,actor]);
      return {revoked:true};
    });
  }
}
