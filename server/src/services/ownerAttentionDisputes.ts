import type {Db} from '../db/index.ts';
import {forbidden,type AuthUser} from '../http/router.ts';
import {projectOwnerAttention,type AttentionRecord,type AttentionSnapshot} from '../domain/ownerAttention.ts';

const MAX_ROWS=200;
// Presentation mapping only: existing moderation queue sorts ascending numeric priority.
// Do not invent a critical flag or a deadline when the underlying case has none.
const priorities:Readonly<Record<number,AttentionRecord['priority']>>={1:'high',2:'normal',3:'low'};
type Source='disputes'|'partner_verification'|'order_sla'|'payment_reconciliation'|'payout_reconciliation';
type SourceRow={source:Source;id:string|null;priority:number|null;created_at:Date|null;due_at:Date|null;observed_at:Date};

function snapshot(source:Source,rows:SourceRow[],asOf:number):AttentionSnapshot{
  const cases=rows.filter(r=>r.source===source&&r.id!==null);
  const records:AttentionRecord[]=[];
  let coverage:AttentionSnapshot['coverage']=source==='payment_reconciliation'||source==='payout_reconciliation'||cases.length>MAX_ROWS?'partial':'complete';
  for(const r of cases.slice(0,MAX_ROWS)){
    // Verification has no urgency/deadline in DocumentsService.queue.
    const priority=source!=='disputes'?'normal':r.priority===null?undefined:priorities[r.priority];
    const appearedAt=r.created_at===null?NaN:new Date(r.created_at).getTime();
    const dueAt=r.due_at===null?null:new Date(r.due_at).getTime();
    if(!priority||!Number.isFinite(appearedAt)||appearedAt>asOf||(dueAt!==null&&(!Number.isFinite(dueAt)||dueAt>asOf))){coverage='partial';continue;}
    // updatedAt denotes the observation, not when the source entity was edited.
    records.push({id:r.id!,state:'open',priority,appearedAt,updatedAt:asOf,dueAt});
  }
  return {source,coverage,records};
}

/** Server-only; actor must be the authenticated request identity.
 * Source rows share one SQL statement snapshot. No document contents, phone,
 * case text or mutations. Verification covers the existing submitted performer
 * queue only, not other partner onboarding flows. SLA items are recorded
 * incidents awaiting review, not a live count of stalled orders. dueAt is the
 * original stage deadline, not an invented deadline for administrator review.
 * Financial review is partial: explicit needs_review payment/refund intents,
 * manual invoice refunds awaiting confirmation, and failed service payouts.
 * Pending/processing payouts are not classified as failed. Typed IDs identify
 * the source record (refund includes payment ID and refund ID); created_at
 * denotes creation, not review start. No bank calls or financial mutations.
 */
async function readSources(db:Db,actor:AuthUser,includeOperationalSources:boolean){
  if(actor.status!=='active'||!actor.roles.includes('admin'))throw forbidden();
  return db.tx(async q=>{
    const live=await q.one<{id:string}>(
      "select id from users where id=$1 and status='active' and deleted_at is null"+
      " and 'admin'=any(roles) and (admin_preview_until is null or admin_preview_until>now()) for share",[actor.id]);
    if(!live)throw forbidden();
    // Anchor rows preserve timestamp and distinguish a genuinely empty source.
    const rows=await q.query<SourceRow>(`
      select 'disputes' as source,c.id::text as id,c.priority,c.created_at,null::timestamptz as due_at,statement_timestamp() as observed_at
      from (select 1) anchor left join lateral (
        select id,priority,created_at from mod_cases
        where kind='dispute' and status='open'
        order by priority,created_at,id limit $1
      ) c on true
      union all
      select 'partner_verification' as source,p.id::text,null::int,p.created_at,null::timestamptz,statement_timestamp()
      from (select 1 where $2::boolean) anchor left join lateral (
        select u.id,p.submitted_at as created_at from performer_profiles p join users u on u.id=p.user_id
        where $2::boolean and p.verification='pending' and p.submitted_at is not null
        order by p.submitted_at,u.id limit $1
      ) p on true
      union all
      select 'order_sla' as source,s.id::text,null::int,s.opened_at,s.due_at,statement_timestamp()
      from (select 1 where $2::boolean) anchor left join lateral (
        select i.id,i.opened_at,i.due_at from order_sla_incidents i
        where $2::boolean and i.review_state in ('open','investigating')
        order by i.due_at,i.opened_at,i.id limit $1
      ) s on true
      union all
      select 'payment_reconciliation' as source,pay.id,null::int,pay.created_at,null::timestamptz,statement_timestamp()
      from (select 1 where $2::boolean) anchor left join lateral (
        select id,created_at from (
          select 'capture_'||id::text as id,created_at from payment_capture_intents
            where $2::boolean and status='needs_review'
          union all
          select 'cancel_'||id::text,created_at from payment_cancel_intents
            where $2::boolean and status='needs_review'
          union all
          select 'create_'||payment_id::text,created_at from payment_create_intents
            where $2::boolean and status='needs_review'
          union all
          select (case when status='pending_manual_refund' then 'refund_manual_' else 'refund_review_' end)
            ||payment_id::text||'_'||id::text,created_at from payment_refund_requests
            where $2::boolean and status in ('needs_review','pending_manual_refund')
        ) review_intents order by created_at,id limit $1
      ) pay on true
      union all
      select 'payout_reconciliation' as source,po.id::text,null::int,po.created_at,null::timestamptz,statement_timestamp()
      from (select 1 where $2::boolean) anchor left join lateral (
        select id,created_at from payouts where $2::boolean and status='failed'
        order by created_at,id limit $1
      ) po on true
      order by source,priority,created_at,id`,[MAX_ROWS+1,includeOperationalSources]);
    const asOf=new Date(rows[0]!.observed_at).getTime();
    const snapshots=[snapshot('disputes',rows,asOf)];
    if(includeOperationalSources)snapshots.push(snapshot('partner_verification',rows,asOf),snapshot('order_sla',rows,asOf),snapshot('payment_reconciliation',rows,asOf),snapshot('payout_reconciliation',rows,asOf));
    return projectOwnerAttention(snapshots,asOf);
  });
}

export function readOwnerDisputes(db:Db,actor:AuthUser){
  return readSources(db,actor,false);
}
export function readOwnerOperationalSources(db:Db,actor:AuthUser){
  return readSources(db,actor,true);
}
