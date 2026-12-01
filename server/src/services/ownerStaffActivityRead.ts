import type {Db} from '../db/index.ts';
import {bad,forbidden,type AuthUser} from '../http/router.ts';
import {config} from '../config.ts';
import {projectStaffActivity,validateStaffActivityWindow,type StaffActivityWindow,type ReplyEvidence,type DecisionEvidence} from '../domain/ownerStaffActivity.ts';
type ReplyRow=Omit<ReplyEvidence,'openedAt'|'replyAt'|'firstMessageAt'|'deadlineAt'>&{
  openedAt:Date;replyAt:Date;firstMessageAt:Date|null;deadlineAt:Date|null};
type DecisionRow=Omit<DecisionEvidence,'openedAt'|'decidedAt'|'nextAt'>&{openedAt:Date;decidedAt:Date;nextAt:Date|null};
const ms=(x:Date)=>new Date(x).getTime();
const optional=(x:Date|null)=>x===null?null:ms(x);
const LIMIT=10000;
/** Only retained source metadata. No message bodies, phones, client IDs,
 * assignment inference, payroll decisions, or guessed historical SLA rules. */
export async function readOwnerStaffActivity(db:Db,actor:AuthUser,w:StaffActivityWindow,now=()=>Date.now()){
  if(config.sandboxInstance||db.driver!=='pg'||actor.status!=='active'||!actor.roles.includes('admin')||config.adminPhones.length!==1)
    throw forbidden();
  try{validateStaffActivityWindow(w);}catch{throw bad('invalid_activity_window');}
  if(w.endMs>now())throw bad('future_activity_window');
  const start=new Date(w.startMs),end=new Date(w.endMs);
  return db.tx(async q=>{
    await q.query('set transaction isolation level repeatable read');
    const live=await q.one(`select id from users where id=$1 and status='active' and deleted_at is null
      and delete_requested_at is null and owner_id is null and admin_preview_until is null
      and roles=array['admin']::text[] and phone=any($2::text[]) for share`,[actor.id,config.adminPhones]);
    if(!live)throw forbidden();
    const replies=await q.query<ReplyRow>(`select t.id::text as "ticketId",m.sender_id::text as "actorId",
      t.created_at as "openedAt",t.first_staff_reply_at as "replyAt",m.created_at as "firstMessageAt",
      t.sla_deadline_at as "deadlineAt",coalesce(m.sender_id=t.user_id,false) as "selfReply"
      from support_tickets t left join lateral (
        select sender_id,created_at from support_messages where ticket_id=t.id and from_staff=true
        order by id limit 1
      ) m on true
      where t.first_staff_reply_at >= $1 and t.first_staff_reply_at < $2
      order by t.first_staff_reply_at,t.id limit $3`,[start,end,LIMIT+1]);
    const decisions=await q.query<DecisionRow>(`select a.id::text as "eventId",c.id::text as "caseId",
      a.actor_id::text as "actorId",c.kind,
      coalesce(p.created_at,c.created_at) as "openedAt",a.created_at as "decidedAt",
      case when p.id is null then 'initial' when p.action='mod.reopen' then 'reopen' else 'decision' end as previous,
      case when n.id is null then null when n.action='mod.reopen' then 'reopen' else 'decision' end as next,
      n.created_at as "nextAt"
      from audit_log a join mod_cases c on c.id::text=a.target
      left join lateral (select id,action,created_at from audit_log where target=a.target
        and action in ('mod.decide','mod.reopen') and id<a.id order by id desc limit 1) p on true
      left join lateral (select id,action,created_at from audit_log where target=a.target
        and action in ('mod.decide','mod.reopen') and id>a.id and created_at<$2 order by id limit 1) n on true
      where a.action='mod.decide' and a.created_at >= $1 and a.created_at < $2
      order by a.created_at,a.id limit $3`,[start,end,LIMIT+1]);
    const report=projectStaffActivity(w,{replies:replies.slice(0,LIMIT).map(r=>({...r,openedAt:ms(r.openedAt),
      replyAt:ms(r.replyAt),firstMessageAt:optional(r.firstMessageAt),deadlineAt:optional(r.deadlineAt)})),
      decisions:decisions.slice(0,LIMIT).map(r=>({...r,openedAt:ms(r.openedAt),decidedAt:ms(r.decidedAt),nextAt:optional(r.nextAt)})),
      repliesTruncated:replies.length>LIMIT,decisionsTruncated:decisions.length>LIMIT});
    return report;
  });
}
