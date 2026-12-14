// Статистика площадки для админа: то, по чему проверяются цели первых трёх месяцев из плана запуска.
// Все суммы — копейки; периоды — по московскому времени.

import type { Db } from '../db/index.ts';
import { bad } from '../http/router.ts';

const TZ = `'Europe/Moscow'`;

export class StatsService {
  constructor(private db: Db, private now: () => Date) {}

  /** Короткая сводка «Сейчас в TrakSOS» — видят все: сколько исполнителей на линии и заявок за сутки */
  async live() {
    const since = new Date(this.now().getTime() - 86_400_000);
    return this.db.one(
      `select (select count(*)::int from performer_profiles p join users u on u.id=p.user_id
                 where p.kind='master' and p.verification='approved' and u.status='active' and u.deleted_at is null
                   and (case when p.kind='ecu' then 'master' else p.kind::text end)=any(u.roles)
                   and not p.paused and coalesce(p.extras->>'vacation','false') in ('false','0','')
                   and p.line_status in ('online','on_call','on_job')) as masters_online,
              (select count(*)::int from performer_profiles p join users u on u.id=p.user_id
                 where p.kind='tow' and p.verification='approved' and u.status='active' and u.deleted_at is null
                   and (case when p.kind='ecu' then 'master' else p.kind::text end)=any(u.roles)
                   and not p.paused and coalesce(p.extras->>'vacation','false') in ('false','0','')
                   and p.line_status in ('online','on_call','on_job')) as tow_online,
              (select count(*)::int from orders where created_at >= $1) as orders_24h,
              (select count(*)::int from orders where status in ('accepted','en_route','arrived','working','awaiting_confirmation')) as in_work,
              (select count(*)::int from orders where status='completed' and completed_at >= $1) as done_24h`, [since]);
  }

  async overview(days = 30) {
    if (!Number.isSafeInteger(days) || days < 1 || days > 365)
      throw bad('bad_stats_period','Период статистики должен быть от 1 до 365 суток');
    return this.db.tx(async q => {
      await q.query('set transaction isolation level repeatable read read only');
    const asOf = this.now();
    const since = new Date(asOf.getTime() - days * 86_400_000);
    const p = [since];
    const [totals, byDay, byService, cancels, speed, money, people, top, repeat, zones, brands] = await Promise.all([
      q.one(
        `select count(*)::int as created,
                count(*) filter (where status='completed')::int as completed,
                count(*) filter (where status='cancelled')::int as cancelled,
                count(*) filter (where status='no_performer')::int as no_performer,
                count(*) filter (where status in ('awaiting_owner','searching','accepted','en_route','arrived','working','awaiting_confirmation'))::int as active,
                count(*) filter (where is_sos)::int as sos,
                count(*) filter (where night)::int as night
           from orders where created_at >= $1`, p),
      q.query(
        `select to_char(date_trunc('day', created_at at time zone ${TZ}), 'YYYY-MM-DD') as day,
                count(*)::int as created, count(*) filter (where status='completed')::int as completed,
                count(*) filter (where status='no_performer')::int as no_performer
           from orders where created_at >= $1 group by 1 order by 1`, p),
      q.query(
        `select service, count(*)::int as created, count(*) filter (where status='completed')::int as completed,
                coalesce(avg(coalesce(call_out_amount,0)::bigint + coalesce(work_amount,0)) filter (where status='completed'), 0)::int as avg_check
           from orders where created_at >= $1 group by service order by created desc`, p),
      q.query(
        `select coalesce(cancel_stage, 'searching') as stage, count(*)::int as n from orders
          where status='cancelled' and created_at >= $1 group by 1 order by n desc`, p),
      q.one(
        `select percentile_cont(0.5) within group (order by extract(epoch from accepted_at - created_at)) filter (where accepted_at is not null) as accept_median_s,
                percentile_cont(0.5) within group (order by extract(epoch from arrived_at - accepted_at)) filter (where arrived_at is not null) as arrive_median_s,
                count(*) filter (where accepted_at - created_at <= interval '5 minutes')::int as accepted_5min,
                count(*) filter (where accepted_at is not null)::int as accepted
           from orders where created_at >= $1`, p),
      q.one(
        `select coalesce(sum(amount) filter (where account='platform'), 0)::float8 as platform_income,
                coalesce(sum(amount) filter (where account='platform' and kind in ('refund','adjustment')), 0)::float8 as platform_costs,
                coalesce(-sum(amount) filter (where account='client' and kind='payment'), 0)::float8 as online_turnover,
                coalesce(sum(amount) filter (where account='client' and kind='refund'), 0)::float8 as refunds
           from ledger_entries where created_at >= $1`, p),
      q.one(
        `select (select count(*)::int from users where created_at >= $1) as new_users,
                (select count(*)::int from performer_profiles where verification='approved') as performers_approved,
                (select count(*)::int from performer_profiles p join users u on u.id=p.user_id
                 where p.verification='approved' and u.status='active' and u.deleted_at is null
                   and (case when p.kind='ecu' then 'master' else p.kind::text end)=any(u.roles)
                   and not p.paused and coalesce(p.extras->>'vacation','false') in ('false','0','')
                   and p.line_status in ('online','on_call','on_job')) as performers_online,
                (select count(*)::int from performer_profiles where verification='pending' and submitted_at is not null) as verification_queue,
                (select count(*)::int from users where company_inn is not null) as companies,
                (select count(*)::int from support_tickets where status='open') as support_open`, p),
      q.query(
        `select u.id, u.name, u.rating::float as rating, count(*)::int as completed,
                coalesce(sum(coalesce(o.call_out_amount,0)::bigint + coalesce(o.work_amount,0)), 0)::float8 as turnover
           from orders o join users u on u.id=o.performer_id
          where o.status='completed' and o.completed_at >= $1 group by u.id order by completed desc limit 10`, p),
      q.one(
        `with c as (select client_id, count(*) n from orders where status='completed' group by client_id)
         select count(*)::int as clients, count(*) filter (where n >= 2)::int as returned from c
          where client_id in (select client_id from orders where status='completed' and completed_at >= $1)`, p),
      q.query(
        `select zone_id, count(*)::int as created, count(*) filter (where status='no_performer')::int as no_performer
           from orders where created_at >= $1 group by zone_id order by created desc`, p),
      // Спрос по маркам и моделям: какие машины чаще ломаются и кого из мастеров не хватает
      q.query(
        `select coalesce(brand, 'не указана') as brand, coalesce(model, '') as model, count(*)::int as created,
                count(*) filter (where status='no_performer')::int as no_performer, round(avg(year))::int as avg_year
           from orders where created_at >= $1 group by 1, 2 order by created desc limit 30`, p),
    ]);
    // An incident may contain repair, tow and workshop stages. Count the
    // customer incident ONCE, while byService above still counts every stage.
    const incidents = (await q.one<{ total: number; multistage: number; stages: number }>(
      `with roots as (
         select id from orders where case_root_id is null and created_at >= $1
       ), grouped as (
         select r.id as root_id,
                (count(distinct s.id) + count(distinct b.id))::int as stage_count
           from roots r
           join orders s on s.id=r.id or s.case_root_id=r.id
           left join service_bookings b on b.from_order_id=s.id or b.case_root_id=r.id
          group by r.id
       ), standalone as (
         select count(*)::int as n from service_bookings
          where from_order_id is null and case_root_id is null and created_at >= $1
       )
       select ((select count(*) from grouped) + (select n from standalone))::int as total,
              (select count(*) from grouped where stage_count > 1)::int as multistage,
              (coalesce((select sum(stage_count) from grouped),0) + (select n from standalone))::int as stages`, [since]
    ))!;
    const workshopStats = await q.one<{ service: string; created: number; completed: number; avg_check: number }>(
      `select 'sto' as service, count(*)::int as created,
              count(*) filter (where status='closed')::int as completed,
              coalesce(avg(amount - coalesce(discount,0)) filter (where status='closed' and amount is not null),0)::int as avg_check
         from service_bookings where created_at >= $1`, [since]);
    const t = totals!;
    const closed = t.completed + t.cancelled + t.no_performer;
    return {
      days, since, asOf,
      incidents: { ...incidents, multistageShare: incidents.total ? Math.round(incidents.multistage * 1000 / incidents.total) / 1000 : 0 },
      totals: t,
      rates: {
        completion: closed ? round(t.completed / closed) : null,
        noPerformer: t.created ? round(t.no_performer / t.created) : null,
        accepted5min: speed!.accepted ? round(speed!.accepted_5min / speed!.accepted) : null,
        repeat: repeat!.clients ? round(repeat!.returned / repeat!.clients) : null,
      },
      speed: {
        acceptMedianMin: speed!.accept_median_s == null ? null : Math.round(Number(speed!.accept_median_s) / 6) / 10,
        arriveMedianMin: speed!.arrive_median_s == null ? null : Math.round(Number(speed!.arrive_median_s) / 60),
      },
      money: money!, people: people!, byDay,
      byService: workshopStats?.created ? [...byService, workshopStats] : byService,
      cancels, top, zones, brands,
    };
    });
  }

  /** Сводка для админа: сегодня, деньги за месяц, работа, качество */
  async summary() {
    return this.db.tx(async q => {
      await q.query('set transaction isolation level repeatable read read only');
    const now = this.now();
    const msk = new Date(now.getTime() + 3 * 3600_000);
    const dayStart = new Date(Date.UTC(msk.getUTCFullYear(), msk.getUTCMonth(), msk.getUTCDate()) - 3 * 3600_000);
    const monthStart = new Date(Date.UTC(msk.getUTCFullYear(), msk.getUTCMonth(), 1) - 3 * 3600_000);
    const r = await q.one<any>(
      `select (select count(*)::int from orders where created_at >= $1) as orders_today,
              (select count(*)::int from performer_profiles p join users u on u.id=p.user_id
                 where p.kind='master' and p.verification='approved' and u.status='active' and u.deleted_at is null
                   and (case when p.kind='ecu' then 'master' else p.kind::text end)=any(u.roles)
                   and not p.paused and coalesce(p.extras->>'vacation','false') in ('false','0','')
                   and p.line_status in ('online','on_call','on_job')) as masters_online,
              (select count(*)::int from performer_profiles p join users u on u.id=p.user_id
                 where p.kind='tow' and p.verification='approved' and u.status='active' and u.deleted_at is null
                   and (case when p.kind='ecu' then 'master' else p.kind::text end)=any(u.roles)
                   and not p.paused and coalesce(p.extras->>'vacation','false') in ('false','0','')
                   and p.line_status in ('online','on_call','on_job')) as tow_online,
              (select count(*)::int from mod_cases where status='open' and kind='dispute') as disputes_open,
              (select count(*)::int from mod_cases where status='open') as mod_open,
              (select count(*)::int from support_tickets where status='open') as support_open,
              (select coalesce(sum(total - refunded_amount), 0)::float8 from payments where status in ('captured','partially_refunded') and updated_at >= $2) as paid_month,
              (select coalesce(sum(amount), 0)::float8 from ledger_entries where account='platform' and created_at >= $2) as platform_month,
              (select coalesce(sum(b), 0)::float8 from (select sum(amount) as b from ledger_entries where account='performer' group by performer_id) x where b > 0) as to_payout,
              (select coalesce(sum(total), 0)::float8 from payments where status='held') as frozen,
              (select count(*)::int from orders where status='awaiting_confirmation') as awaiting_confirmation,
              (select coalesce(sum(d), 0)::float8 from (select -sum(amount) as d from ledger_entries where kind in ('cash_commission','cash_commission_paid') group by performer_id) x where d > 0) as cash_debts,
              (select percentile_cont(0.5) within group (order by extract(epoch from arrived_at - accepted_at)) from orders where arrived_at is not null and created_at >= $2) as arrive_median_s,
              (select count(*)::int from orders where service='consult' and status='completed' and created_at >= $2) as consults,
              (select count(*)::int from orders c where c.service='consult' and c.status='completed' and c.created_at >= $2
                and exists (select 1 from orders v where v.consult_of=c.id and v.created_at >= $2)) as consults_to_visit,
              (select count(*)::int from users where created_at >= $2 and owner_id is null and roles @> '{client}') as new_clients,
              (select count(*)::int from order_events where type='performer_dropped' and created_at >= $2) as drops_month,
              (select count(*)::int from orders where status='completed' and completed_at >= $2) as completed_month,
              (select round(avg(rating)::numeric, 2)::float from users where rating is not null and roles && '{master,tow}') as performers_rating`,
      [dayStart, monthStart]);
    const rep = await q.one<{ clients: number; returned: number }>(
      `with c as (select client_id, count(*) n from orders where status='completed' group by client_id)
       select count(*)::int as clients, count(*) filter (where n >= 2)::int as returned from c`);
    // Actual coordinates of approved partner workshops; not client tracking.
    const centers = await q.query<{
      id: string; name: string; address: string; lat: number; lng: number;
    }>(`select id, name, address, lat, lng from service_centers
       where verification='approved' and paused=false
         and lat between -90 and 90 and lng between -180 and 180
         and not (lat=0 and lng=0)
       order by name, id limit 30`);
    return {
      today: { orders: r.orders_today, mastersOnline: r.masters_online, towOnline: r.tow_online, disputesOpen: r.disputes_open, modOpen: r.mod_open, supportOpen: r.support_open },
      money: { paidMonth: r.paid_month, platformMonth: r.platform_month, toPayout: r.to_payout, frozen: r.frozen, awaitingConfirmation: r.awaiting_confirmation, cashDebts: r.cash_debts },
      work: { mastersOnline: r.masters_online, towOnline: r.tow_online, arriveMedianMin: r.arrive_median_s == null ? null : Math.round(Number(r.arrive_median_s) / 60),
        consultToVisit: r.consults ? round(r.consults_to_visit / r.consults) : null, newClients: r.new_clients },
      quality: { disputesOpen: r.disputes_open, dropsMonth: r.drops_month, completedMonth: r.completed_month, performersRating: r.performers_rating,
        repeat: rep?.clients ? round(rep.returned / rep.clients) : null },
      coverage: { centers },
    };
    });
  }

  /** Живые заявки с последними событиями */
  async liveOrders(filter?:{view:'all'|'alerts'|'sos'|'searching'|'owner';q:string}) {
    const view=filter?.view??'all';
    const qNorm=(filter?.q??'').toLocaleLowerCase('ru-RU').replace(/[^\p{L}\p{N}]+/gu,' ').trim();
    return this.db.tx(async q => {
      await q.query('set transaction isolation level repeatable read read only');
    const rows = await q.query(
      `select o.id, o.number, o.service, o.status, o.is_sos, o.created_at, o.address, o.estimate->>'zoneName' as zone,
              o.accepted_at,o.en_route_at,o.arrived_at,o.dispatch_started_at,o.case_root_id,
              e.depart_event_at,
              e.owner_approval_at, count(*) over()::int as active_total,
              cl.name as client_name, pf.name as performer_name, (o.performer_id is not null) as performer_assigned
         from orders o left join users cl on cl.id=o.client_id left join users pf on pf.id=o.performer_id
         left join lateral (
           select max(created_at) as last_event_at,
                  max(created_at) filter(where type='owner_approval_requested') as owner_approval_at,
                  max(created_at) filter(where type in ('dispatch_started','retry','performer_dropped')) as search_event_at,
                  max(created_at) filter(where type='accepted') as accepted_event_at,
                  max(created_at) filter(where type='depart') as depart_event_at,
                  max(created_at) filter(where type='arrive') as arrived_event_at
             from order_events where order_id=o.id
         ) e on true
        cross join lateral (select coalesce(case o.status
          when 'searching' then coalesce(o.dispatch_started_at,e.search_event_at) <= now()-case when o.is_sos then interval '3 minutes' else interval '10 minutes' end
          when 'awaiting_owner' then e.owner_approval_at <= now()-interval '10 minutes'
          when 'accepted' then coalesce(o.accepted_at,e.accepted_event_at) <= now()-interval '10 minutes'
          when 'en_route' then e.last_event_at <= now()-interval '40 minutes'
          when 'arrived' then coalesce(o.arrived_at,e.arrived_event_at) <= now()-interval '30 minutes'
          when 'working' then e.last_event_at <= now()-interval '90 minutes'
          when 'awaiting_confirmation' then e.last_event_at <= now()-interval '25 minutes'
          else false end,false) as needs_attention) p
        where o.status in ('awaiting_owner','searching','accepted','en_route','arrived','working','awaiting_confirmation')
          and ($1='all' or ($1='alerts' and p.needs_attention) or ($1='sos' and o.is_sos)
            or ($1='searching' and o.status='searching') or ($1='owner' and o.status='awaiting_owner'))
          and ($2='' or exists (
            select 1 from unnest(array[o.number::text,cl.name,pf.name,o.address,o.estimate->>'zoneName',o.service]) f(value)
            where strpos(trim(regexp_replace(
             lower(translate(coalesce(f.value,''),'АБВГДЕЁЖЗИЙКЛМНОПРСТУФХЦЧШЩЪЫЬЭЮЯ','абвгдеёжзийклмнопрстуфхцчшщъыьэюя') collate "C"),
             '[[:space:][:punct:]«»—–‑…№„“”‘’]+',' ','g')),$2)>0
          ))
        order by o.is_sos desc, p.needs_attention desc, o.created_at desc, o.id limit 100`,[view,qNorm]);
    const ids = rows.map((r: any) => r.id);
    const ev = ids.length ? await q.query<{ order_id: string; type: string; created_at: Date }>(
      `select order_id, type, created_at from (select e.*, row_number() over (partition by order_id order by created_at desc) rn from order_events e where order_id = any($1::uuid[])) x where rn <= 5 order by created_at desc`, [ids]) : [];
    return rows.map((r: any) => ({ ...r, events: ev.filter((e) => e.order_id === r.id).map((e) => ({ type: e.type, at: e.created_at })) }));
    });
  }
}

const round = (x: number) => Math.round(x * 1000) / 1000;
