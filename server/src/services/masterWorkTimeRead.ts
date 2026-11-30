import type { Db, Queryable } from '../db/index.ts';
import { bad, forbidden, HttpError } from '../http/router.ts';
import { summarizeMasterWorkTime, type WorkObservation } from './masterWorkTime.ts';

const day = 86_400_000;
const maxOrders = 10_000, maxEvents = 50_000;
const assignmentTypes = new Set(['accepted','offer_chosen','offer_autopicked']);
const resetTypes = new Set(['performer_dropped','retry','cancelled','no_performer']);
export interface RoadOrder {
  orderId: string;
  acceptedMs: number | null;
  departMs: number | null;
  arriveMs: number | null;
}
export interface RoadEvent {
  orderId: string;
  type: string;
  actorId: string | null;
  assignedId: string | null;
  atMs: number | null;
}
const ms = (n: unknown): n is number => typeof n === 'number' && Number.isSafeInteger(n);
function civilDate(s: string): number {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s) || s < '2015-01-01')
    throw bad('bad_work_period','Укажите дату не ранее 2015 года');
  const v=Date.parse(s+'T00:00:00Z');
  if (!ms(v) || new Date(v).toISOString().slice(0,10)!==s)
    throw bad('bad_work_period','Некорректная дата');
  return v;
}
export function workPeriod(fromDate: string, untilDate: string) {
  const a=civilDate(fromDate), b=civilDate(untilDate);
  if (b<=a || b-a>366*day)
    throw bad('bad_work_period','Период от 1 до 366 календарных дней');
  // Europe/Moscow has used UTC+03:00 continuously since October 2014.
  return {fromMs:a-3*3_600_000,toMs:b-3*3_600_000};
}

// Input events in canonical id order. Only latest current assignment is eligible.
// Canonical order fields are timing boundaries; events corroborate them.
// A late, missing, duplicate or wrong-actor transition is not evidence.
export function currentRoadObservation(actorId: string, order: RoadOrder,
    events: readonly RoadEvent[]): WorkObservation {
  const unknown: WorkObservation = {orderId:order.orderId,phase:'road',
    startMs:null,endMs:null,evidence:'unknown'};
  if (events.some(e=>e.orderId!==order.orderId)) throw new Error('mixed order events');
  const {acceptedMs,departMs,arriveMs}=order;
  if (!ms(acceptedMs)||!ms(departMs)||!ms(arriveMs)||
      acceptedMs>departMs||departMs>=arriveMs) return unknown;
  let assignment=-1;
  for (let i=0;i<events.length;i++) if (assignmentTypes.has(events[i].type)) assignment=i;
  if (assignment<0) return unknown;
  // Assignment event is written inside a transaction: PostgreSQL now() can
  // precede the application timestamp of accepted_at. Do not equate them.
  const assigned=events[assignment];
  if (assigned.assignedId!==actorId || !ms(assigned.atMs) ||
      assigned.atMs>departMs) return unknown;
  const after=events.slice(assignment+1);
  const road=after.filter(e=>e.type==='depart'||e.type==='arrive');
  if (road.length!==2 || road[0].type!=='depart'||road[1].type!=='arrive'||
      road.some(e=>e.actorId!==actorId||!ms(e.atMs))) return unknown;
  const departEvent=road[0].atMs!, arriveEvent=road[1].atMs!;
  if (departEvent<departMs || departEvent>arriveMs || arriveEvent<arriveMs ||
      arriveEvent<departEvent) return unknown;
  const arrivalIndex=after.indexOf(road[1]);
  // Terminal cancellation after arrival does not erase the confirmed road.
  // Any reset before arrival, or reassignment signal afterwards, invalidates it.
  if (after.some((e,i)=>resetTypes.has(e.type) &&
      (i<=arrivalIndex || e.type!=='cancelled'))) return unknown;
  return {orderId:order.orderId,phase:'road',startMs:departMs,
    endMs:arriveMs,evidence:'confirmed_event'};
}

async function assertMaster(q: Queryable, actorId: string) {
  const live=await q.one(`select id from users where id=$1::uuid
    and status='active' and deleted_at is null and 'master'=any(roles)`,[actorId]);
  if (!live) throw forbidden('Статистика доступна действующему выездному мастеру');
}

export async function readMasterWorkTime(db: Db, actorId: string, fromDate:string,untilDate:string) {
  const period=workPeriod(fromDate,untilDate);
  if (db.driver!=='pg') throw new HttpError(503,'work_time_unavailable');
  const result=await db.tx(async q=>{
    await q.query('set transaction isolation level repeatable read read only');
    await assertMaster(q,actorId);
    // Deliberately current ownership only. Excludes remote consult, tow, ECU
    // workshops, unassigned and historical replaced performers.
    const orders=await q.query<RoadOrder>(`select o.id as "orderId",
      floor(extract(epoch from o.accepted_at)*1000)::float8 as "acceptedMs",
      floor(extract(epoch from o.en_route_at)*1000)::float8 as "departMs",
      floor(extract(epoch from o.arrived_at)*1000)::float8 as "arriveMs"
      from orders o where o.performer_id=$1::uuid
      and o.service in ('electric','diag','air','autonomy','tyre','hydraulics')
      and coalesce(o.accepted_at,o.created_at)<$3::timestamptz
      and (coalesce(o.completed_at,o.cancelled_at) is null
        or coalesce(o.completed_at,o.cancelled_at)>$2::timestamptz)
      order by o.id limit 10001`,
      [actorId,new Date(period.fromMs),new Date(period.toMs)]);
    if(orders.length>maxOrders)throw bad('work_time_limit','Сократите период: слишком много заявок');
    const events=orders.length ? await q.query<RoadEvent>(`select e.order_id as "orderId",
      e.type,e.actor_id as "actorId",
      case when e.type='accepted' then e.actor_id else b.performer_id end as "assignedId",
      floor(extract(epoch from e.created_at)*1000)::float8 as "atMs"
      from order_events e
      left join bids b on b.order_id=e.order_id and b.id::text=(e.data->>'offerId')
        and e.type in ('offer_chosen','offer_autopicked')
      where e.order_id=any($1::uuid[])
        and e.type in ('accepted','offer_chosen','offer_autopicked','performer_dropped',
          'retry','cancelled','no_performer','depart','arrive')
      order by e.order_id,e.id limit 50001`,[orders.map(o=>o.orderId)]) : [];
    if(events.length>maxEvents)throw bad('work_time_limit','Сократите период: слишком много событий');
    const byOrder=new Map<string,RoadEvent[]>();
    for(const e of events){const list=byOrder.get(e.orderId)??[];list.push(e);byOrder.set(e.orderId,list);}
    const observations=orders.map(o=>currentRoadObservation(actorId,o,byOrder.get(o.orderId)??[]));
    // Road finished before the period is not a missing in-period observation.
    // Unknown intervals remain in the scoped denominator rather than hidden.
    const relevant=observations.filter(o=>o.endMs===null||(o.endMs>period.fromMs && o.startMs!==null && o.startMs<period.toMs));
    const totals=summarizeMasterWorkTime({...period,
      orders:relevant.map(o=>({orderId:o.orderId,expectedPhases:['road']})),
      observations:relevant});
    return {fromDate,untilDate,timeZone:'Europe/Moscow' as const,
      scope:'current_assigned_roadside_orders' as const,
      availability:{road:'partial',diagnosis:'unavailable',repair:'unavailable'} as const,
      historyCoverage:'current_assignment_only' as const,
      totals};
  });
  // Reject a role revoked during the snapshot; authentication of the request
  // itself is the router's responsibility. No claim of continuous revocation.
  await assertMaster(db,actorId);
  return result;
}
