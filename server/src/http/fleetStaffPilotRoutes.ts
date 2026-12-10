// Opt-in isolated pilot. Reuses the #345 membership/invitation/scope registry;
// never grants a public role, legacy owner_id, finance or general owner access.
import {z} from 'zod';
import type {Db} from '../db/index.ts';
import {bad,forbidden,notFound,parse,type Router,type AuthedCtx} from './router.ts';
import {normalizePhone} from '../util.ts';
import {FleetOrganizationInvitations,ids,lockOrg,lockAccounts,owner} from '../services/fleetOrganizationInvitations.ts';
import {FleetOrganizationMemberships} from '../services/fleetOrganizationMemberships.ts';
import {FleetOrganizationVehicleScope} from '../services/fleetOrganizationVehicleScope.ts';
import {readFleetMechanicCabinet} from '../services/fleetOrganizationCabinet.ts';
import {readFleetMechanicHistory} from '../services/fleetMechanicHistory.ts';
import {readFleetMechanicVehicleOverview} from '../services/fleetMechanicVehicleOverview.ts';
import {FleetMechanicTasks,taskCreateSchema,taskActionSchema} from '../services/fleetMechanicTasks.ts';
import {readFleetAccountantCabinet} from '../services/fleetAccountantCabinet.ts';

const root='/api/fleet/staff';
const id=z.string().uuid();
const active=(alias:string)=>`${alias}.status='active' and ${alias}.deleted_at is null and ${alias}.delete_requested_at is null and ${alias}.admin_preview_until is null and ${alias}.owner_id is null`;
const ownerActive=` ${active('u')} and u.roles=array['client']::text[] `;
const actorActive=` ${active('a')} and a.roles in (array['client']::text[],array['driver']::text[]) `;
type Live={live(ids:string[],event:Record<string,unknown>):void};

export function registerFleetStaffPilotRoutes(r:Router,db:Db,requested:boolean,notifier:Live){
  const enabled=requested&&db.driver==='pg';
  const empty={enabled:false,contexts:[],invitations:[]};
  r.get(root,true,async(c:AuthedCtx)=>{
    if(!enabled)return empty;
    const actor=c.user.id;
    // One database snapshot for both lists; only active, addressed records.
    const result=await db.one<{contexts:unknown[];invitations:unknown[]}>(`
      with orgs as (
        select o.id,o.created_by,coalesce(u.company_name,'Автопарк') as name
        from fleet_organizations o join users u on u.id=o.created_by
        join fleet_organization_memberships own on own.organization_id=o.id
          and own.user_id=u.id and own.member_role='owner' and own.ended_at is null
        where ${ownerActive}
          and (select count(*) from fleet_organizations sibling
            join fleet_organization_memberships sm on sm.organization_id=sibling.id
              and sm.user_id=u.id and sm.member_role='owner' and sm.ended_at is null
            where sibling.created_by=u.id)=1
      ), allowed as (
        select id from users a where a.id=$1 and ${actorActive}
      ), contexts as (
        select o.id as "organizationId",o.name,m.id as "membershipId",m.member_role as role
        from orgs o join fleet_organization_memberships m on m.organization_id=o.id
        join allowed a on a.id=m.user_id
        where m.ended_at is null and (m.member_role in ('mechanic','accountant') or
          (m.member_role='owner' and o.created_by=a.id))
        order by o.id limit 2
      ), invites as (
        select i.id,o.id as "organizationId",o.name,i.expires_at as "expiresAt",i.member_role as role
        from fleet_organization_invitations i join orgs o on o.id=i.organization_id
        join allowed a on a.id=i.target_user_id
        where i.member_role in ('mechanic','accountant') and i.accepted_at is null and i.revoked_at is null
          and i.expires_at>clock_timestamp() and i.invited_by=o.created_by
          and not exists(select 1 from fleet_organization_memberships m where m.user_id=a.id and m.ended_at is null)
          and not exists(select 1 from fleet_organization_memberships m where m.user_id=a.id and m.ended_at>=i.created_at)
        order by i.created_at desc limit 50
      )
      select coalesce((select jsonb_agg(to_jsonb(contexts)) from contexts),'[]'::jsonb) as contexts,
        coalesce((select jsonb_agg(to_jsonb(invites)) from invites),'[]'::jsonb) as invitations
    `,[actor]);
    return {enabled:true,contexts:result?.contexts??[],invitations:result?.invitations??[]};
  });
  if(!enabled)return false;
  const invitations=new FleetOrganizationInvitations(db);
  const memberships=new FleetOrganizationMemberships(db);
  const scopes=new FleetOrganizationVehicleScope(db);
  const tasks=new FleetMechanicTasks(db);
  const notify=(...actors:string[])=>notifier.live(actors,{type:'fleet_staff'});
  const requirePilotOrg=async(org:string)=>{
    ids(org);
    if(!await db.one(`select o.id from fleet_organizations o join users u on u.id=o.created_by
      join fleet_organization_memberships m on m.organization_id=o.id and m.user_id=u.id
        and m.member_role='owner' and m.ended_at is null
      where o.id=$1 and ${ownerActive} and
      (select count(*) from fleet_organizations sibling join fleet_organization_memberships sm
        on sm.organization_id=sibling.id and sm.user_id=u.id and sm.member_role='owner' and sm.ended_at is null
        where sibling.created_by=u.id)=1`,[org]))throw notFound();
  };
  const requireCreator=async(actor:string,org:string)=>{
    await requirePilotOrg(org);
    if(!await db.one('select id from fleet_organizations where id=$1 and created_by=$2',[org,actor]))throw forbidden();
  };
  const target=async(org:string,membership:string)=>{
    ids(org,membership);
    const m=await db.one<{user_id:string}>(`select user_id from fleet_organization_memberships
      where organization_id=$1 and id=$2 and member_role in ('mechanic','accountant')`,[org,membership]);
    if(!m)throw notFound();return m.user_id;
  };
  const p=root+'/organizations/:org';
  r.get(p+'/manage',true,async(c:AuthedCtx)=>{
    const org=c.params.org,actor=c.user.id;
    await requireCreator(actor,org);
    return db.tx(async q=>{
      await lockOrg(q,org);
      const accounts=await lockAccounts(q,actor);
      await owner(q,org,accounts.get(actor));
      if(!await q.one('select id from fleet_organizations where id=$1 and created_by=$2',[org,actor]))throw forbidden();
      const employees=await q.query(`select m.id,coalesce(u.name,'Сотрудник') as name,m.member_role as role from fleet_organization_memberships m
        join users u on u.id=m.user_id where m.organization_id=$1 and m.member_role in ('mechanic','accountant') and m.ended_at is null order by m.id limit 100`,[org]);
      const vehicles=await q.query('select id,brand,model,year,plate from vehicles where owner_id=$1 order by id limit 100',[actor]);
      const grants=await q.query(`select s.id,s.membership_id as "membershipId",s.vehicle_id as "vehicleId"
        from fleet_organization_vehicle_scopes s join fleet_organization_memberships m on m.id=s.membership_id
        join vehicles v on v.id=s.vehicle_id and v.owner_id=$2
        where m.organization_id=$1 and m.member_role='mechanic' and m.ended_at is null
          and s.legacy_owner_id=$2 and s.revoked_at is null and s.invalidated_at is null
        order by s.id limit 10000`,[org,actor]);
      const pending=await q.query(`select i.id,coalesce(u.name,'Сотрудник') as name,i.expires_at as "expiresAt",i.member_role as role
        from fleet_organization_invitations i join users u on u.id=i.target_user_id
        where i.organization_id=$1 and i.invited_by=$2 and i.member_role in ('mechanic','accountant')
        and i.revoked_at is null and i.accepted_at is null and i.expires_at>clock_timestamp()
        order by i.created_at desc limit 100`,[org,actor]);
      return {employees,vehicles,grants,pending};
    });
  });
  r.post(p+'/invite',true,async(c:AuthedCtx)=>{
    const org=c.params.org,actor=c.user.id;
    await requireCreator(actor,org);
    const input=parse(z.object({phone:z.string().min(7).max(30),role:z.enum(['mechanic','accountant']).default('mechanic')}).strict(),c.body);
    const phone=normalizePhone(input.phone);
    if(!phone)throw bad('invalid_phone','Проверьте номер');
    const account=await db.one<{id:string}>('select id from users where phone=$1',[phone]);
    if(!account)throw bad('invitation_unavailable','Приглашение недоступно для этого аккаунта');
    const invite=await invitations.create(actor,org,account.id,input.role,3600);
    notify(actor,account.id);return invite;
  });
  r.post(root+'/invitations/:id/accept',true,async(c:AuthedCtx)=>{
    const inviteId=c.params.id,actor=c.user.id;ids(inviteId);
    const i=await db.one<{organization_id:string;invited_by:string}>(`select organization_id,invited_by
      from fleet_organization_invitations where id=$1 and target_user_id=$2 and member_role in ('mechanic','accountant')`,[inviteId,actor]);
    if(!i)throw notFound();
    await requireCreator(i.invited_by,i.organization_id);
    const out=await invitations.accept(actor,inviteId);
    notify(actor,i.invited_by);return out;
  });
  r.post(p+'/invitations/:id/revoke',true,async(c:AuthedCtx)=>{
    const org=c.params.org,actor=c.user.id,inviteId=c.params.id;ids(inviteId);
    await requireCreator(actor,org);
    const i=await db.one<{target_user_id:string}>(`select target_user_id from fleet_organization_invitations
      where id=$1 and organization_id=$2 and member_role in ('mechanic','accountant') and invited_by=$3`,[inviteId,org,actor]);
    if(!i)throw notFound();
    const out=await invitations.revoke(actor,org,inviteId);notify(actor,i.target_user_id);return out;
  });
  r.post(p+'/members/:id/vehicles',true,async(c:AuthedCtx)=>{
    const org=c.params.org,actor=c.user.id,membership=c.params.id;
    await requireCreator(actor,org);
    const employee=await target(org,membership);
    const {vehicleId}=parse(z.object({vehicleId:id}).strict(),c.body);
    const out=await scopes.grant(actor,org,membership,vehicleId);notify(actor,employee);return out;
  });
  r.post(p+'/grants/:id/revoke',true,async(c:AuthedCtx)=>{
    const org=c.params.org,actor=c.user.id,grant=c.params.id;ids(grant);
    await requireCreator(actor,org);
    const row=await db.one<{user_id:string}>(`select m.user_id from fleet_organization_vehicle_scopes s
      join fleet_organization_memberships m on m.id=s.membership_id where s.id=$1
      and m.organization_id=$2 and m.member_role='mechanic'`,[grant,org]);
    if(!row)throw notFound();
    const out=await scopes.revoke(actor,org,grant);notify(actor,row.user_id);return out;
  });
  r.post(p+'/members/:id/end',true,async(c:AuthedCtx)=>{
    const org=c.params.org,actor=c.user.id,membership=c.params.id;
    await requirePilotOrg(org);
    const employee=await target(org,membership);
    if(actor!==employee)await requireCreator(actor,org);
    const {reason}=parse(z.object({reason:z.string().trim().min(1).max(500)}).strict(),c.body);
    const out=await memberships.end(actor,org,membership,reason);
    const creator=await db.one<{created_by:string}>('select created_by from fleet_organizations where id=$1',[org]);
    notify(actor,employee,...(creator?[creator.created_by]:[]));return out;
  });
  r.get(p+'/vehicles',true,async(c:AuthedCtx)=>{
    const org=c.params.org;await requirePilotOrg(org);
    const cursor=c.query.get('after');
    return readFleetMechanicCabinet(db,c.user.id,org,50,cursor);
  });
  r.get(p+'/vehicles/:vehicle/overview',true,async(c:AuthedCtx)=>{
    const org=c.params.org;await requirePilotOrg(org);
    return readFleetMechanicVehicleOverview(db,c.user.id,org,parse(id,c.params.vehicle));
  });
  r.get(p+'/vehicles/:vehicle/history',true,async(c:AuthedCtx)=>{
    const org=c.params.org;await requirePilotOrg(org);
    return readFleetMechanicHistory(db,c.user.id,org,parse(id,c.params.vehicle),c.query.get('after'));
  });
  const before=(c:AuthedCtx)=>{
    const value=c.query.get('before');if(value===null)return null;
    return parse(z.coerce.number().int().min(1).max(10001),value);
  };
  r.get(p+'/tasks/archive',true,async(c:AuthedCtx)=>{
    const org=c.params.org;await requireCreator(c.user.id,org);
    return tasks.archive(c.user.id,org,c.query.get('after'));
  });
  r.get(p+'/tasks/archive/:task/events',true,async(c:AuthedCtx)=>{
    const org=c.params.org;await requireCreator(c.user.id,org);
    return tasks.archiveEvents(c.user.id,org,parse(id,c.params.task),before(c));
  });
  r.get(p+'/grants/:id/tasks/:task/events',true,async(c:AuthedCtx)=>{
    const org=c.params.org;await requireCreator(c.user.id,org);
    return tasks.ownerEvents(c.user.id,org,parse(id,c.params.id),parse(id,c.params.task),before(c));
  });
  r.get(p+'/vehicles/:vehicle/tasks/:task/events',true,async(c:AuthedCtx)=>{
    const org=c.params.org;await requirePilotOrg(org);
    return tasks.mechanicEvents(c.user.id,org,parse(id,c.params.vehicle),parse(id,c.params.task),before(c));
  });
  r.get(p+'/grants/:id/tasks/receipts/:request',true,async(c:AuthedCtx)=>{
    const org=c.params.org;await requireCreator(c.user.id,org);
    return tasks.ownerReceipt(c.user.id,org,parse(id,c.params.id),parse(id,c.params.request));
  });
  r.get(p+'/vehicles/:vehicle/tasks/receipts/:request',true,async(c:AuthedCtx)=>{
    const org=c.params.org;await requirePilotOrg(org);
    return tasks.mechanicReceipt(c.user.id,org,parse(id,c.params.vehicle),parse(id,c.params.request));
  });
  r.get(p+'/grants/:id/tasks',true,async(c:AuthedCtx)=>{
    const org=c.params.org;await requireCreator(c.user.id,org);
    return tasks.ownerList(c.user.id,org,parse(id,c.params.id),c.query.get('after'));
  });
  r.post(p+'/grants/:id/tasks',true,async(c:AuthedCtx)=>{
    const org=c.params.org;await requireCreator(c.user.id,org);
    return tasks.create(c.user.id,org,parse(id,c.params.id),parse(taskCreateSchema,c.body));
  });
  r.post(p+'/grants/:id/tasks/:task/action',true,async(c:AuthedCtx)=>{
    const org=c.params.org;await requireCreator(c.user.id,org);
    return tasks.ownerAction(c.user.id,org,parse(id,c.params.id),parse(id,c.params.task),parse(taskActionSchema,c.body));
  });
  r.get(p+'/vehicles/:vehicle/tasks',true,async(c:AuthedCtx)=>{
    const org=c.params.org;await requirePilotOrg(org);
    return tasks.mechanicList(c.user.id,org,parse(id,c.params.vehicle),c.query.get('after'));
  });
  r.post(p+'/vehicles/:vehicle/tasks/:task/action',true,async(c:AuthedCtx)=>{
    const org=c.params.org;await requirePilotOrg(org);
    return tasks.mechanicAction(c.user.id,org,parse(id,c.params.vehicle),parse(id,c.params.task),parse(taskActionSchema,c.body));
  });
  r.get(p+'/accounting/invoices',true,async(c:AuthedCtx)=>{
    const org=c.params.org;await requirePilotOrg(org);
    return readFleetAccountantCabinet(db,c.user.id,org,50,c.query.get('after'),{number:c.query.get('number')??'',document:c.query.get('document')??'',bank:c.query.get('bank')??''});
  });
  return true;
}
