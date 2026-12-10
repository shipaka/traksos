// Admin control of unmet demand, alerts to workers, and scheduled commission campaigns.
// All demand figures are derived from the original orders, including closed ones.
import type { Db } from '../db/index.ts';
import type { AuthUser } from '../http/router.ts';
import type { Notifier } from './notify.ts';
import { bad, notFound } from '../http/router.ts';

const SERVICES = ['electric','diag','air','autonomy','tyre','hydraulics','tow','consult','ecu'] as const;
const AUDIENCES = ['master','tow','service','all_workers'] as const;
export type Audience = typeof AUDIENCES[number];
type WorkerAudience = Exclude<Audience,'all_workers'>;

// Shared live eligibility for the feed and the durable broadcast. Aliases are
// fixed in both queries; roleFilter is a SQL parameter, never user-provided SQL.
const announcementRecipient = (roleFilter: '$2' | 'null') => `
  u.status='active' and u.deleted_at is null and (
    ((${roleFilter}::text is null or ${roleFilter}::text='master')
      and a.audience in ('master','all_workers') and 'master'=any(u.roles)
      and p.verification='approved'
      and (a.service is null or a.service=any(coalesce(p.specialties,'{}'::text[]))
        or (a.service='ecu' and 'electric'=any(coalesce(p.specialties,'{}'::text[])))))
    or ((${roleFilter}::text is null or ${roleFilter}::text='tow')
      and a.audience in ('tow','all_workers') and 'tow'=any(u.roles)
      and p.verification='approved' and (a.service is null or a.service='tow'))
    or ((${roleFilter}::text is null or ${roleFilter}::text='service')
      and a.audience in ('service','all_workers') and 'service'=any(u.roles)
      and exists(select 1 from service_centers center
        where center.owner_id=u.id and center.verification='approved'))
  )`;


export class OpsService {
  constructor(private db: Db, private now: () => Date = () => new Date()) {}

  async demand(days = 7, waitMinutes = 15) {
    const since = new Date(this.now().getTime() - Math.min(365, Math.max(1, days)) * 86_400_000);
    const [summary, hourly, byService, byServiceZone, incidents, unresolvedPreview] = await Promise.all([
      this.db.one<any>(`select count(*)::int as total,
          count(*) filter (where status='completed')::int as completed,
          count(*) filter (where status='no_performer' or exists
          (select 1 from order_events ev where ev.order_id=orders.id and ev.type='no_performer'))::int as unfilled,
          count(*) filter (where status='cancelled' and accepted_at is null)::int as cancelled_before_acceptance,
          count(*) filter (where status='searching' and created_at < $2::timestamptz - $3::int * interval '1 minute')::int as waiting_now,
          count(*) filter (where accepted_at is not null and accepted_at > created_at + $3::int * interval '1 minute')::int as accepted_late,
          count(*) filter (where accepted_at is null and status='no_performer')::int as never_accepted,
          count(*) filter (where status <> 'no_performer' and exists (select 1 from order_events ev where ev.order_id=orders.id and ev.type='no_performer'))::int as recovered_after_retry,
          round((avg(extract(epoch from accepted_at-created_at)) filter (where accepted_at is not null))/60.0,1) as average_accept_minutes
        from orders where created_at >= $1`,
        [since, this.now(), waitMinutes]),
      this.db.query<any>(`select extract(hour from created_at at time zone 'Europe/Moscow')::int as hour,
          count(*)::int as total,
          count(*) filter (where status='no_performer' or exists
          (select 1 from order_events ev where ev.order_id=orders.id and ev.type='no_performer'))::int as unfilled,
          count(*) filter (where status='cancelled' and accepted_at is null)::int as cancelled_before_acceptance,
          count(*) filter (where status='searching' and created_at < $2::timestamptz - $3::int * interval '1 minute')::int as waiting_now,
          count(*) filter (where accepted_at > created_at + $3::int * interval '1 minute')::int as accepted_late
        from orders where created_at >= $1
        group by 1 order by 1`, [since, this.now(), waitMinutes]),
      this.db.query<any>(`select service,
          count(*)::int as total,
          count(*) filter (where status='completed')::int as completed,
          count(*) filter (where status='no_performer' or exists
          (select 1 from order_events ev where ev.order_id=orders.id and ev.type='no_performer'))::int as unfilled,
          count(*) filter (where status='cancelled' and accepted_at is null)::int as cancelled_before_acceptance,
          count(*) filter (where status='searching' and created_at < $2::timestamptz - $3::int * interval '1 minute')::int as waiting_now,
          count(*) filter (where accepted_at > created_at + $3::int * interval '1 minute')::int as accepted_late
        from orders where created_at >= $1 group by service order by unfilled desc, total desc`,
        [since, this.now(), waitMinutes]),
      // Aggregate only original requests in the administrator-only endpoint.
      // A zone ID is a coarse demand grouping, not a precise GPS coordinate;
      // names, driver contacts and route samples are never in this dataset.
      this.db.query<any>(`select o.service,
          coalesce(nullif(o.zone_id,''),'unknown') as zone_id,
          count(*)::int as total,
          count(*) filter (where o.status='no_performer' or exists
            (select 1 from order_events ev where ev.order_id=o.id and ev.type='no_performer'))::int as unfilled
        from orders o where o.created_at >= $1
        group by o.service,coalesce(nullif(o.zone_id,''),'unknown')
        having count(*) filter (where o.status='no_performer' or exists
          (select 1 from order_events ev where ev.order_id=o.id and ev.type='no_performer')) > 0
        order by unfilled desc,total desc,o.service,zone_id limit 100`,[since]),
      this.db.query<any>(`select o.id, o.number, o.service, o.status, o.is_sos, o.zone_id,
          o.address, o.created_at, o.accepted_at, o.cancelled_at, o.cancel_reason,
          exists(select 1 from order_events ev where ev.order_id=o.id and ev.type='no_performer') as had_no_performer,
          extract(epoch from (coalesce(o.accepted_at,o.cancelled_at,$2::timestamptz)-o.created_at))/60.0 as elapsed_minutes,
          r.state as review_state, r.note as review_note, r.reviewed_at
        from orders o left join order_ops_reviews r on r.order_id=o.id
        where o.created_at >= $1
          and (o.status='no_performer'
            or exists(select 1 from order_events ev where ev.order_id=o.id and ev.type='no_performer')
            or (o.status='cancelled' and o.accepted_at is null)
            or (o.status='searching' and o.created_at < $2::timestamptz - $3::int * interval '1 minute')
            or o.accepted_at > o.created_at + $3::int * interval '1 minute')
        order by case when o.status='searching' then 0 when o.status='no_performer' then 1 else 2 end,
          o.is_sos desc, o.created_at desc limit 250`,
        [since, this.now(), waitMinutes]),
      // Independent, bounded projection; unrelated incident rows cannot hide this queue.
      this.db.query<any>(`select o.id,o.number,o.service,o.status,o.is_sos,o.address,o.zone_id,
        r.state as review_state,count(*) over()::int as total
        from orders o left join order_ops_reviews r on r.order_id=o.id
        where o.created_at >= $1 and o.status='no_performer' and r.state is distinct from 'resolved'
        order by o.is_sos desc,o.created_at desc,o.id limit 5`,[since]),
    ]);
    return { days, waitMinutes, timezone: 'Europe/Moscow', summary, hourly, byService, byServiceZone, incidents,
      unresolvedNoPerformer:{total:unresolvedPreview[0]?.total??0,items:unresolvedPreview.map(({total,...row})=>row)} };
  }

  async review(actor: AuthUser, orderId: string, state: 'open' | 'investigating' | 'resolved', note: string) {
    const result = await this.db.tx(async q => {
      const o = await q.one<{ id: string }>('select id from orders where id=$1', [orderId]);
      if (!o) throw notFound('Заявка не найдена');
      await q.query(`insert into order_ops_reviews(order_id,state,note,reviewed_by)
        values ($1,$2,$3,$4) on conflict (order_id) do update set
          state=excluded.state,note=excluded.note,reviewed_by=excluded.reviewed_by,reviewed_at=now()`,
        [orderId,state,note,actor.id]);
      await q.query(`insert into audit_log(actor_id,action,target,data)
        values ($1,'ops.review',$2,$3)`,[actor.id,orderId,{state,note}]);
      return {ok:true, orderId, state, note};
    });
    return result;
  }

  async announcements(audience?: Audience, includeHistory = false, service?: string) {
    const rows = await this.db.query<any>(`select id,audience,service,title,body,starts_at,ends_at,published,created_at,notified_at,notified_count
      from worker_announcements
      where ($1::boolean or (published=true and starts_at <= $2 and ends_at > $2))
        and ($3::text is null or audience in ($3,'all_workers'))
        and ($4::text is null or service is null or service=$4)
      order by created_at desc limit 100`,
      [includeHistory,this.now(),audience??null,service??null]);
    return rows;
  }


  /** Current/future published notices must not be hidden by newer drafts. */
  async adminAnnouncements(){
    const at=this.now();
    return this.db.query<any>(`select id,audience,service,title,body,starts_at,ends_at,published,created_at,notified_at,notified_count
      from worker_announcements where published and ends_at > $1
      union all
      (select id,audience,service,title,body,starts_at,ends_at,published,created_at,notified_at,notified_count
      from worker_announcements where not published or ends_at <= $1
      order by created_at desc,id desc limit 100)
      order by created_at desc,id desc`,[at]);
  }

  async adminAnnouncement(id:string){
    const row=await this.db.one<any>(`select id,audience,service,title,body,starts_at,ends_at,published,created_at,notified_at,notified_count
      from worker_announcements where id=$1`,[id]);
    if(!row)throw notFound('Объявление не найдено');
    return row;
  }

  async workerAnnouncements(actor:AuthUser, audience:WorkerAudience|null, service:string|null) {
    return this.db.query(`select a.id,a.audience,a.service,a.title,a.body,a.starts_at,a.ends_at,a.published,a.created_at
      from worker_announcements a
      join users u on u.id=$1
      left join performer_profiles p on p.user_id=u.id
      where a.published=true and a.starts_at <= $3 and a.ends_at > $3
        and ($4::text is null or a.service is null or a.service=$4)
        and ${announcementRecipient('$2')}
      order by a.created_at desc,a.id desc limit 100`,
      [actor.id,audience,this.now(),service]);
  }

  async publish(actor: AuthUser,p: {
    audience:Audience; service?:string|null; title:string;body:string;
    startsAt:string;endsAt:string;published:boolean;requestId?:string;
  }) {
    if (!AUDIENCES.includes(p.audience)) throw bad('bad_audience','Неизвестная аудитория');
    if (p.service && !SERVICES.includes(p.service as any)) throw bad('bad_service','Неизвестный тип услуги');
    const start = new Date(p.startsAt), end = new Date(p.endsAt);
    if (!Number.isFinite(+start)||!Number.isFinite(+end)||end<=start) throw bad('bad_dates','Проверьте даты');
    if (end.getTime()-start.getTime()>90*86_400_000) throw bad('too_long','Объявление не длиннее 90 дней');
    if (p.published && end <= this.now()) throw bad('expired','Истёкшее объявление нельзя опубликовать');
    return this.db.tx(async q => {
      const row=await q.one<any>(`insert into worker_announcements(id,audience,service,title,body,starts_at,ends_at,published,created_by)
        values (coalesce($9::uuid,gen_random_uuid()),$1,$2,$3,$4,$5,$6,$7,$8) on conflict(id) do nothing returning id,audience,service,title,body,starts_at,ends_at,published`,
        [p.audience,p.service??null,p.title,p.body,start,end,p.published,actor.id,p.requestId??null]);
      if(!row)throw bad('announcement_request_exists','Запись с этим ID уже существует — сначала сверка');
      await q.query(`insert into audit_log(actor_id,action,target,data) values($1,'ops.announcement',$2,$3)`,
        [actor.id,row.id,{audience:p.audience,service:p.service,published:p.published,startsAt:p.startsAt,endsAt:p.endsAt}]);
      return row;
    });
  }

  async editAnnouncementDraft(actor:AuthUser,id:string,p:{
    audience:Audience;service?:string|null;title:string;body:string;startsAt:string;endsAt:string;
  }){
    if(!AUDIENCES.includes(p.audience))throw bad('bad_audience','Неизвестная аудитория');
    if(p.service&&!SERVICES.includes(p.service as any))throw bad('bad_service','Неизвестный тип услуги');
    const start=new Date(p.startsAt),end=new Date(p.endsAt);
    if(!Number.isFinite(+start)||!Number.isFinite(+end)||end<=start||+end-+start>90*86_400_000)throw bad('bad_dates','Проверьте даты');
    return this.db.tx(async q=>{
      const current=await q.one<any>('select id,published,notified_at from worker_announcements where id=$1 for update',[id]);
      if(!current)throw notFound('Объявление не найдено');
      if(current.published||current.notified_at)throw bad('not_draft','Редактировать можно только неопубликованный черновик без рассылки');
      const row=await q.one<any>(`update worker_announcements set audience=$2,service=$3,title=$4,body=$5,starts_at=$6,ends_at=$7,updated_at=now()
        where id=$1 returning id,audience,service,title,body,starts_at,ends_at,published,notified_at`,[id,p.audience,p.service??null,p.title,p.body,start,end]);
      await q.query(`insert into audit_log(actor_id,action,target,data) values($1,'ops.announcement.edit',$2,$3)`,[actor.id,id,{audience:p.audience,service:p.service??null,startsAt:p.startsAt,endsAt:p.endsAt}]);
      return row;
    });
  }

  async setAnnouncementPublished(actor:AuthUser,id:string,published:boolean) {
    return this.db.tx(async q=>{
      // Lock and validate the real saved interval in the same transaction;
      // an old draft must never become a misleading "published" notice.
      const current=await q.one<{id:string;ends_at:Date}>(
        'select id,ends_at from worker_announcements where id=$1 for update',[id]);
      if(!current)throw notFound('Объявление не найдено');
      if(published && new Date(current.ends_at) <= this.now())
        throw bad('expired','Истёкшее объявление нельзя опубликовать');
      const row=await q.one<any>(`update worker_announcements set published=$2,updated_at=now()
        where id=$1 returning id,published,title`,[id,published]);
      await q.query(`insert into audit_log(actor_id,action,target,data) values ($1,'ops.announcement.status',$2,$3)`,
        [actor.id,id,{published}]);
      return row;
    });
  }

  async setCampaignEnabled(actor:AuthUser,id:string,enabled:boolean) {
    return this.db.tx(async q=>{
      await q.query(`select pg_advisory_xact_lock(hashtext('commission-campaigns'))`);
      const campaign=await q.one<any>(`select id,service,starts_at,ends_at,enabled
        from commission_campaigns where id=$1 for update`,[id]);
      if(!campaign)throw notFound('Акция не найдена');
      if(enabled){
        const clash=await q.one<{id:string}>(`select id from commission_campaigns
          where id<>$1 and enabled and starts_at<$3 and ends_at>$2
            and (service=$4 or service is null or $4::text is null) limit 1`,
          [id,campaign.starts_at,campaign.ends_at,campaign.service]);
        if(clash)throw bad('campaign_overlap','Временные интервалы акций пересекаются. Конфликтующая акция: '+clash.id);
        if(new Date(campaign.ends_at)<=this.now())throw bad('expired','Истёкшую акцию включать нельзя');
      }
      const row=await q.one<any>(`update commission_campaigns set enabled=$2,updated_at=now()
        where id=$1 returning id,enabled,service,commission_pct::float as commission_pct`,[id,enabled]);
      await q.query(`insert into audit_log(actor_id,action,target,data) values ($1,'ops.campaign.status',$2,$3)`,
        [actor.id,id,{enabled}]);
      return row;
    });
  }

  async activeCampaigns() {
    return this.db.query<any>(`select id,service,commission_pct::float as commission_pct,
      starts_at,ends_at,reason from commission_campaigns
      where enabled and starts_at <= $1 and ends_at > $1
      order by commission_pct,ends_at limit 25`,[this.now()]);
  }

  async notifyAnnouncement(actor:AuthUser,id:string,notifier:Notifier) {
    // Claim once so a double click cannot spam workers. Drafts and expired notices
    // cannot be broadcast. Keep a safe recipient cap for the pilot.
    const recipients = await this.db.tx(async q=>{
      const row=await q.one<any>(`select id,title,body,service,audience,published,starts_at,ends_at,notified_at
         from worker_announcements where id=$1 for update`,[id]);
      if(!row)throw notFound('Объявление не найдено');
      if(row.notified_at)throw bad('already_notified','Объявление уже отправлено');
      if(!row.published||this.now()<new Date(row.starts_at)||this.now()>=new Date(row.ends_at))
        throw bad('not_active','Для рассылки сначала опубликуйте действующее объявление');
      const users=await q.query<{id:string}>(`select u.id from users u
        join worker_announcements a on a.id=$1
        left join performer_profiles p on p.user_id=u.id
        where ${announcementRecipient('null')} limit 501`,[id]);
      if(users.length===0)throw bad('no_recipients',
        'Пока нет подходящих получателей. Объявление сохранено — можно повторить рассылку после подключения партнёров');
      if(users.length>500)throw bad('too_many_recipients','Для массовой рассылки более 500 исполнителям обратитесь к администратору сервера');
      // Persist each recipient's in-app notice BEFORE claiming this announcement
      // sent. If the transaction fails, both the claim and notifications roll
      // back together, so the operator may safely retry without losing news.
      // Push delivery happens only after commit and is best-effort.
      await q.query(`insert into notifications(user_id,kind,title,body,data)
        select recipients.user_id,'announcement',$2,$3,$4::jsonb
        from unnest($1::uuid[]) as recipients(user_id)`,
        [users.map(u=>u.id),row.title,row.body,JSON.stringify({announcementId:id})]);
      await q.query(`update worker_announcements set notified_at=$2,notified_count=$3 where id=$1`,
        [id,this.now(),users.length]);
      await q.query(`insert into audit_log(actor_id,action,target,data) values($1,'ops.announcement.notify',$2,$3)`,
        [actor.id,id,{audience:row.audience,service:row.service,count:users.length}]);
      return {title:row.title,body:row.body,ids:users.map(u=>u.id)};
    });
    // In-app notices were inserted atomically with notified_at. Do NOT call
    // notify() here (which would insert duplicates outside the transaction).
    // A transient push/live failure cannot make a committed send look retryable.
    for(let i=0;i<recipients.ids.length;i+=50){
      try{
        await notifier.deliverStored(recipients.ids.slice(i,i+50),
          {type:'announcement',announcementId:id},
          {kind:'normal',title:recipients.title,body:recipients.body,data:{announcementId:id}});
      }catch(error){
        console.warn('[ops.announcement.delivery]',error);
      }
    }
    return {ok:true,recipients:recipients.ids.length};
  }

  async campaigns() {
    return this.db.query<any>(`select id,service,commission_pct::float as commission_pct,
      starts_at,ends_at,enabled,reason,created_at from commission_campaigns order by created_at desc limit 100`);
  }

  async campaign(actor:AuthUser,p:{
    service?:string|null;commissionPct:number;startsAt:string;endsAt:string;enabled:boolean;reason:string;
  }) {
    if(p.service&&!SERVICES.includes(p.service as any)) throw bad('bad_service','Неизвестная услуга');
    // ECU handoffs have no roadside auction; telephone consultation is
    // billed separately. Neither can ever apply a worker commission campaign.
    if(p.service==='ecu'||p.service==='consult')
      throw bad('no_dispatch_commission','Для выбранной услуги нет комиссии выездного исполнителя');
    // The approved worker fee is 5%; a shortage campaign is a discount,
    // not authority to raise commission above the agreed baseline.
    if(!Number.isFinite(p.commissionPct)||p.commissionPct<0||p.commissionPct>5)
      throw bad('bad_commission_pct','Временная комиссия допускается только от 0 до 5%');
    const start=new Date(p.startsAt),end=new Date(p.endsAt);
    if(!Number.isFinite(+start)||!Number.isFinite(+end)||end<=start) throw bad('bad_dates','Проверьте даты');
    if(end.getTime()-start.getTime()>31*86_400_000) throw bad('too_long','Акция не длиннее 31 дня');
    if(start.getTime()<this.now().getTime()-60_000) throw bad('past','Акцию нельзя назначить задним числом');
    return this.db.tx(async q=>{
      // Explicit overlap prevention: no ambiguous competing discounts for same service.
      await q.query(`select pg_advisory_xact_lock(hashtext('commission-campaigns'))`);
      if(p.enabled){
        const clash=await q.one<{id:string}>(`select id from commission_campaigns
          where enabled and starts_at<$2 and ends_at>$1 and
          (service=$3 or service is null or $3::text is null) limit 1`,[start,end,p.service??null]);
        if(clash)throw bad('campaign_overlap','На это время уже назначена акция по комиссии. Конфликтующая акция: '+clash.id);
      }
      const row=await q.one<any>(`insert into commission_campaigns(service,commission_pct,starts_at,ends_at,enabled,reason,created_by)
        values($1,$2,$3,$4,$5,$6,$7) returning id,service,commission_pct::float as commission_pct,starts_at,ends_at,enabled,reason`,
        [p.service??null,p.commissionPct,start,end,p.enabled,p.reason,actor.id]);
      await q.query(`insert into audit_log(actor_id,action,target,data) values($1,'ops.campaign',$2,$3)`,
        [actor.id,row.id,row]);
      return row;
    });
  }

  /** Called at order creation. Only dispatch work has a worker fee. */
  async commissionFor(service:string, at:Date) {
    if(service==='consult'||service==='ecu')return null;
    return this.db.one<{id:string;commission_pct:number}>(`select id,commission_pct::float as commission_pct
      from commission_campaigns where enabled and starts_at <= $1 and ends_at > $1
      and (service=$2 or service is null)
      order by (service is not null) desc,starts_at desc limit 1`,[at,service]);
  }
}
