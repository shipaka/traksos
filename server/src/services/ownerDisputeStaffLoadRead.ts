import {config as staffConfig} from '../config.ts';
import type {Db,Queryable} from '../db/index.ts';
import {bad,forbidden,type AuthUser} from '../http/router.ts';
import {projectStaffLoad,validateStaffRoster,type StaffRoster,type StaffLoadEvidence} from '../domain/ownerDisputeStaffLoad.ts';

type Row={staffId:string;eligible:boolean;openDisputes:string|null;asOf:Date};
/** Permanent admin read. Roster is server configuration, not request data.
 * Only existing open disputes assigned in their current reopen generation count.
 * It does not measure work in other queues, attendance, or real-time presence. */
export async function readDisputeStaffLoad(db:Db,actor:AuthUser,roster?:StaffRoster,protectedStaff=false){
  if(actor.status!=='active'||!actor.roles.includes('admin'))throw forbidden();
  if(db.driver!=='pg')throw bad('unsupported_driver','Контроль нагрузки доступен только в PostgreSQL');
  const config=roster===undefined?undefined:validateStaffRoster(structuredClone(roster));
  return db.tx(async q=>{
    if(protectedStaff&&(staffConfig.sandboxInstance||staffConfig.adminPhones.length!==1))throw forbidden();
    const live=await q.one("select id from users where id=$1 and status='active' and deleted_at is null and 'admin'=any(roles) and admin_preview_until is null"+
      (protectedStaff?" and delete_requested_at is null and owner_id is null and roles=array['admin']::text[] and phone=any($2::text[])":"")+" for share",
      protectedStaff?[actor.id,staffConfig.adminPhones]:[actor.id]);
    if(!live)throw forbidden();
    if(!config)return {coverage:'unavailable' as const,asOf:null,rosterVersion:null,items:[],recommendedStaffId:null,routing:'admin_queue' as const};
    return readStaffLoadInTransaction(q,config,protectedStaff);
  });
}

/** Internal snapshot reader; caller owns ACL, validated config and transaction. */
export async function readStaffLoadInTransaction(q:Queryable,config:StaffRoster,protectedStaff=false){
  const rows=await q.query<Row>(`
    with roster as (select unnest($1::uuid[]) as id),
    eligible as (
      select u.id from users u join roster r on r.id=u.id
      where u.status='active' and u.deleted_at is null
        and u.roles && array['admin','moderator']::text[] and u.admin_preview_until is null
        ${protectedStaff?"and u.delete_requested_at is null and u.owner_id is null and ((u.roles=array['admin']::text[] and u.phone=any($2::text[])) or (u.roles=array['moderator']::text[] and u.phone=any($3::text[])))":""}
    ),
    counts as (
      select a.assignee,count(*)::text as n
      from mod_cases c
      left join lateral (select id from audit_log where action='mod.reopen' and target=c.id::text
        order by id desc limit 1) g on true
      join lateral (select data->>'assigneeId' as assignee from audit_log
        where action='owner.dispute.assignment.v1' and target=c.id::text
          and data->>'generation'=coalesce(g.id::text,'0')
        order by id desc limit 1) a on true
      join eligible e on e.id::text=a.assignee
      where c.kind='dispute' and c.status='open'
      group by a.assignee
    )
    select r.id::text as "staffId",e.id is not null as eligible,
      case when e.id is null then null else coalesce(c.n,'0') end as "openDisputes",
      statement_timestamp() as "asOf"
    from roster r left join eligible e on e.id=r.id
      left join counts c on c.assignee=r.id::text
    order by r.id`,protectedStaff?[config.staff.map(s=>s.staffId),staffConfig.adminPhones.length===1?staffConfig.adminPhones:[],staffConfig.moderatorPhones]:[config.staff.map(s=>s.staffId)]);
  const clock=rows[0]?.asOf??(await q.one<{asOf:Date}>('select statement_timestamp() as "asOf"'))!.asOf;
  const evidence:StaffLoadEvidence[]=rows.map(r=>{
    const n=r.openDisputes!==null&&/^(0|[1-9][0-9]*)$/.test(r.openDisputes)?Number(r.openDisputes):NaN;
    return {staffId:r.staffId,eligible:r.eligible,openDisputes:Number.isSafeInteger(n)&&n>=0?n:null};
  });
  return projectStaffLoad(config,evidence,new Date(clock).getTime());
}
