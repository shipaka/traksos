import type {FleetCostSource} from './fleetCostReport.ts';
import type {Evidence} from '../domain/fleetCostComparison.ts';

// A deliberately partial source. Existing STO events are accounting attestations,
// not independent bank verification. Dates are posting dates in Moscow, not
// inferred settlement dates. Never substitute invoice totals or booking status.
export const fleetCostWorkshopSource:FleetCostSource=async(q,context)=>{
  const [a,b]=context.periods;
  const rows=await q.query<Evidence>(`
    select 'service_payment_events' as source,e.id::text as "operationId",
      s.client_id::text as "payerId",s.vehicle_id::text as "vehicleId",
      'workshop_invoice' as category,
      to_char(e.created_at at time zone 'Europe/Moscow','YYYY-MM-DD') as date,
      'actual' as kind,
      (case when e.kind='refund' then -e.amount::bigint else e.amount::bigint end)::text as "amountKopecks"
    from service_payment_events e
    join service_bookings s on s.id=e.booking_id
    join vehicles v on v.id=s.vehicle_id and v.owner_id=s.client_id
    where s.client_id=$1 and s.vehicle_id=any($2::uuid[])
      and e.kind in ('receipt','refund')
      and ((e.created_at >= ($3::date::timestamp at time zone 'Europe/Moscow')
        and e.created_at < ($4::date::timestamp at time zone 'Europe/Moscow'))
        or (e.created_at >= ($5::date::timestamp at time zone 'Europe/Moscow')
        and e.created_at < ($6::date::timestamp at time zone 'Europe/Moscow')))
    order by e.created_at,e.id
    limit 10001`,[context.payerId,context.vehicleIds,a.from,a.toExclusive,b.from,b.toExclusive]);
  // Do not silently truncate: a bounded report cannot describe all observed rows.
  if(rows.length>10000)throw Error('Fleet workshop evidence exceeds report limit');
  return {coverage:[{actual:'partial',outstanding:'unavailable'},
    {actual:'partial',outstanding:'unavailable'}],evidence:rows};
};
