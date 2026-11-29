import type { Queryable } from '../db/index.ts';

// #325: creation cohort of stored roadside orders, not all search attempts or all demand.
// Internal read only. No geographic inference from IP, default zone or guest visits.
const zones = {spb:['spb'],lo:['kad30','gat','tos','vyb','lug','kir','ust']} as const;
const services = ['electric','air','autonomy','tyre','hydraulics','diag','tow'] as const;
export type RegionalOrderScope = {
  region: keyof typeof zones; zone: string; service: typeof services[number];
  night: boolean; from: Date; until: Date;
};
const maxRows=5000;
const reasons=['not_connected','temporarily_unavailable','no_response','offers_withdrawn','unknown'] as const;
type Reason=typeof reasons[number];
type Row={status:string;reason:string|null;n:number;dispatched:number};

export async function readRegionalOrderCohort(db:Queryable, scope:RegionalOrderScope, environment:'production'|'sandbox'|'unknown') {
  if (!Object.hasOwn(zones,scope.region) || !(zones[scope.region] as readonly string[]).includes(scope.zone) ||
      !services.includes(scope.service) || typeof scope.night!=='boolean' ||
      !(scope.from instanceof Date) || !(scope.until instanceof Date) ||
      !Number.isFinite(+scope.from) || !Number.isFinite(+scope.until) ||
      +scope.until<=+scope.from || +scope.until-+scope.from>30*86400000)
    throw new Error('Invalid regional order scope');
  const identity={region:scope.region,zone:scope.zone,service:scope.service,night:scope.night,from:scope.from.toISOString(),until:scope.until.toISOString()};
  // A caller must establish database provenance before invoking this adapter.
  if (environment!=='production') return {scope:identity,coverage:'unavailable' as const,reason:'non_production_or_unknown' as const,counts:null};
  const rows=await db.query<Row>(`
    with cohort as (
      select o.id,o.status,o.dispatch_started_at from orders o
      join users payer on payer.id=o.client_id
      join users author on author.id=o.created_by
      where o.location_region=$1 and o.zone_id=$2 and o.service=$3 and o.night=$4
        and o.created_at >= $5 and o.created_at < $6
        and payer.admin_preview_until is null and author.admin_preview_until is null
      order by o.created_at,o.id limit $7
    )
    select c.status,
      case when c.status='no_performer' then
        case when e.actor_id is null and e.id is not null then e.data->>'absenceReason' else null end
      else null end as reason,
      count(*)::int as n,count(c.dispatch_started_at)::int as dispatched
    from cohort c
    left join lateral (
      select id,actor_id,data from order_events e
      where c.status='no_performer' and e.order_id=c.id and e.type='no_performer'
        and e.id>coalesce((select max(r.id) from order_events r where r.order_id=c.id and r.type in ('retry','performer_dropped')),0)
      order by e.id desc limit 1
    ) e on true
    group by 1,2
  `,[scope.region,scope.zone,scope.service,scope.night,scope.from,scope.until,maxRows+1]);
  const total=rows.reduce((n,r)=>n+r.n,0);
  if(total>maxRows) return {scope:identity,coverage:'unavailable' as const,reason:'cohort_limit' as const,counts:null};
  const absence:Record<Reason,number>={not_connected:0,temporarily_unavailable:0,no_response:0,offers_withdrawn:0,unknown:0};
  let dispatched=0,awaitingOwner=0,cancelled=0,completed=0,other=0;
  for(const r of rows){
    dispatched+=r.dispatched;
    if(r.status==='no_performer'){
      const reason=reasons.includes(r.reason as Reason)?r.reason as Reason:'unknown';
      absence[reason]+=r.n;
    } else if(r.status==='awaiting_owner') awaitingOwner+=r.n;
    else if(r.status==='cancelled') cancelled+=r.n;
    else if(r.status==='completed') completed+=r.n;
    else other+=r.n;
  }
  // Current state of a creation cohort, not a frozen historical result. The
  // preview exclusion uses current flags, not a complete historical test marker.
  // No coverage or SLA inference from these counts; never claim a green region.
  return {scope:identity,coverage:'partial' as const,reason:'stored_creation_cohort_only' as const,
    counts:{total,dispatched,awaitingOwner,cancelled,completed,other,absence}};
}
