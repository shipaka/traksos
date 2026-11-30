import type {Db,Queryable} from '../db/index.ts';
import {bad,forbidden,type AuthUser} from '../http/router.ts';

const LIMIT=100;
const eligibility="status='active' and deleted_at is null and roles && array['admin','moderator']::text[] and admin_preview_until is null";
const ACTION='owner.dispute.assignment.v1';
type StaffRow={id:string;name:string|null;admin:boolean;moderator:boolean};
type QueueRow={caseId:string;number:number;priority:number;createdAt:Date;generation:string;assignmentId:string|null;assignedAt:Date|null};
function guard(db:Db,actor:AuthUser,adminOnly=false){
  if(actor.status!=='active'||!(actor.roles.includes('admin')||(!adminOnly&&actor.roles.includes('moderator'))))
    throw forbidden();
  if(db.driver!=='pg')throw bad('unsupported_driver','Рабочая очередь доступна только в PostgreSQL');
}
async function live(q:Queryable,actor:AuthUser,adminOnly:boolean){
  const u=await q.one<{admin:boolean}>(
    "select 'admin'=any(roles) as admin from users where id=$1 and "+eligibility+
    (adminOnly?" and 'admin'=any(roles)":"")+" for share",[actor.id]);
  if(!u||(!u.admin&&!actor.roles.includes('moderator'))||(adminOnly&&!u.admin))throw forbidden();
  // Require both authenticated and live admin status for administrative reads.
  if(adminOnly&&!actor.roles.includes('admin'))throw forbidden();
}
function limitCheck(limit:number){
  if(!Number.isInteger(limit)||limit<1||limit>LIMIT)throw bad('invalid_limit','Лимит от 1 до 100');
}
/** Only permanent existing staff; no phone, email, tax or access credentials.
 * Eligibility is not a statement that the person is on shift or available. */
export async function listDisputeAssignees(db:Db,actor:AuthUser,limit=100){
  guard(db,actor,true);limitCheck(limit);
  return db.tx(async q=>{
    await live(q,actor,true);
    const rows=await q.query<StaffRow>("select id::text as id,name,'admin'=any(roles) as admin,"+
      "'moderator'=any(roles) as moderator from users where "+eligibility+
      " order by name nulls last,id limit $1",[limit+1]);
    return {items:rows.slice(0,limit).map(r=>({id:r.id,name:r.name,
      roles:[...(r.admin?['admin']:[]),...(r.moderator?['moderator']:[])]})),truncated:rows.length>limit};
  });
}

/** Read-only projection of existing open disputes and their latest assignment
 * in the current reopen generation. Never filters to an arbitrary staff ID
 * supplied by a caller. The fallback queue is strictly admin-only. */
export async function readDisputeStaffQueue(db:Db,actor:AuthUser,scope:'mine'|'admin_queue'='mine',limit=100){
  if(scope!=='mine'&&scope!=='admin_queue')throw bad('invalid_scope','Некорректная очередь');
  const adminOnly=scope==='admin_queue';
  guard(db,actor,adminOnly);limitCheck(limit);
  return db.tx(async q=>{
    await live(q,actor,adminOnly);
    const rows=await q.query<QueueRow>(`
      select c.id::text as "caseId",c.number,c.priority,c.created_at as "createdAt",
        coalesce(g.id::text,'0') as generation,a.id::text as "assignmentId",a.created_at as "assignedAt"
      from mod_cases c
      left join lateral (
        select id from audit_log where action='mod.reopen' and target=c.id::text
        order by id desc limit 1
      ) g on true
      left join lateral (
        select id,created_at,data->>'assigneeId' as assignee
        from audit_log where action=$1 and target=c.id::text
          and data->>'generation'=coalesce(g.id::text,'0')
        order by id desc limit 1
      ) a on true
      left join users u on u.id::text=a.assignee and u.status='active' and u.deleted_at is null
        and u.roles && array['admin','moderator']::text[] and u.admin_preview_until is null
      where c.kind='dispute' and c.status='open' and
        (($2::boolean and u.id is null) or (not $2::boolean and u.id=$3::uuid))
      order by c.priority,c.created_at,c.id limit $4`,[ACTION,adminOnly,actor.id,limit+1]);
    return {scope,coverage:'registered_disputes_only' as const,items:rows.slice(0,limit).map(r=>({
      caseId:r.caseId,number:r.number,priority:r.priority,createdAt:r.createdAt,
      generation:r.generation,assignmentId:r.assignmentId,assignedAt:r.assignedAt})),truncated:rows.length>limit};
  });
}
