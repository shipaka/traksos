import type { Db } from '../db/index.ts';
import { bad, conflict, forbidden, notFound } from '../http/router.ts';

const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const dayMs=86400_000;
function day(value:string){
  const n=Date.parse(value+'T00:00:00Z');
  if(!/^\d{4}-\d{2}-\d{2}$/.test(value)||!Number.isFinite(n)||new Date(n).toISOString().slice(0,10)!==value||
     value<'1900-01-01'||value>'9999-12-30')throw bad('planned_read_range','Укажите существующую дату');
  return n;
}
type Actor={id:string;sessionHash:string};
type Row={
  id:string|null;vehicle_id:string;brand:string;model:string|null;service:string;version:number;
  intent_status:'awaiting_owner'|'owner_allowed'|'rejected';
  requested_start:Date|string;requested_end:Date|string;
  reservation_status:'proposed'|'selected'|'cancelled'|null;
  agreement_version:number|null;proposal_start:Date|string|null;proposal_end:Date|string|null;
};
function project(r:Row,now:number){
  const requested={startsAt:new Date(r.requested_start).toISOString(),endsAt:new Date(r.requested_end).toISOString()};
  const proposal=r.reservation_status&&r.proposal_start!==null&&r.proposal_end!==null?
    {status:r.reservation_status,version:r.agreement_version,startsAt:new Date(r.proposal_start).toISOString(),endsAt:new Date(r.proposal_end).toISOString()}:null;
  const state=r.intent_status==='rejected'?'rejected':r.reservation_status==='cancelled'?'negotiation_cancelled':
    r.reservation_status==='selected'?'performer_selected':r.reservation_status==='proposed'?'awaiting_performer':
    r.intent_status==='owner_allowed'?'owner_allowed':'awaiting_owner';
  return {id:r.id!,vehicle:{id:r.vehicle_id,brand:r.brand,model:r.model},service:r.service,
    version:r.version,ownerDecision:r.intent_status,state,requested,proposal,
    expired:Date.parse(proposal&&proposal.status!=='cancelled'?proposal.startsAt:requested.startsAt)<=now,
    // These are intentions and proposals only. Never infer payment or capacity.
    confirmed:false as const,orderCreated:false as const};
}
/** A separate pending-intent projection, not an alternative to clientCalendar.
 * One statement checks session, current fleet ownership and author scope.
 * Each read is a fresh snapshot; it is not authorization for later mutations.
 */
export class PlannedIntentRead {
  constructor(private db:Db,private now:()=>Date=()=>new Date()){}
  private async rows(actor:Actor,from:string|null,to:string|null,detail:string|null){
    if(this.db.driver!=='pg')throw conflict('planned_read_unavailable','Раздел недоступен');
    if(!uuid.test(actor.id)||! /^[a-f0-9]{64}$/.test(actor.sessionHash))throw forbidden();
    if(detail!==null&&!uuid.test(detail))throw notFound();
    const rows=await this.db.query<Row>(`
      with viewer as (
        select u.id,u.roles,u.owner_id from users u
        join sessions s on s.user_id=u.id and s.token_hash=$2 and s.expires_at>now()
        where u.id=$1 and u.status='active' and u.deleted_at is null and u.admin_preview_until is null
          and (('client'=any(u.roles) and not ('driver'=any(u.roles)) and u.owner_id is null)
            or ('driver'=any(u.roles) and not ('client'=any(u.roles)) and u.owner_id is not null))
      )
      select p.* from viewer a
      left join lateral (
        select i.id,i.vehicle_id,v.brand,v.model,i.service,i.version,i.status as intent_status,
          i.starts_at as requested_start,i.ends_at as requested_end,
          r.status as reservation_status,r.agreement_version,
          r.starts_at as proposal_start,r.ends_at as proposal_end
        from planned_order_intents i
        join vehicles v on v.id=i.vehicle_id and v.owner_id=i.owner_id
        join users o on o.id=i.owner_id and o.status='active' and o.deleted_at is null
          and o.admin_preview_until is null and o.owner_id is null and 'client'=any(o.roles) and not ('driver'=any(o.roles))
        left join performer_time_reservations r on r.planned_intent_id=i.id and r.client_id=i.owner_id
        where (i.owner_id=a.id or (i.created_by=a.id and 'driver'=any(a.roles)
          and a.owner_id=i.owner_id and v.driver_id=a.id
          and (o.fleet->'allow'->>(case when i.service='tow' then 'tow' else 'repair' end)) is distinct from 'false'))
          and (r.id is null or (r.order_id is null and r.agreement_version>0 and r.status in ('proposed','selected','cancelled')))
          and ($5::uuid is null or i.id=$5::uuid)
          and ($3::date is null or (
            (i.starts_at < (($4::date+1)::timestamp at time zone 'Europe/Moscow')
              and i.ends_at > ($3::date::timestamp at time zone 'Europe/Moscow'))
            or (r.status in ('proposed','selected') and r.starts_at < (($4::date+1)::timestamp at time zone 'Europe/Moscow')
              and r.ends_at > ($3::date::timestamp at time zone 'Europe/Moscow'))))
        order by i.starts_at,i.id limit 101
      ) p on true
      order by p.requested_start,p.id`,[actor.id,actor.sessionHash,from,to,detail]);
    if(!rows.length)throw forbidden('Сессия или роль недоступна');
    return rows.filter(r=>r.id!==null);
  }
  async list(actor:Actor,from:string,to:string){
    const first=day(from),last=day(to);
    if(last<first||last-first>=62*dayMs)throw bad('planned_read_range','Выберите период до 62 дней');
    const rows=await this.rows(actor,from,to,null), now=this.now().getTime();
    return {timezone:'Europe/Moscow',from,to,items:rows.slice(0,100).map(r=>project(r,now)),truncated:rows.length>100};
  }
  async detail(actor:Actor,id:string){
    const rows=await this.rows(actor,null,null,id);
    if(!rows[0])throw notFound('Плановое обращение не найдено');
    return project(rows[0],this.now().getTime());
  }
}
