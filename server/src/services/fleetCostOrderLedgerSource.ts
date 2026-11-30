import type {FleetCostSource,FleetCostSourceContext} from './fleetCostReport.ts';
import type {Queryable} from '../db/index.ts';
import type {Evidence} from '../domain/fleetCostComparison.ts';
import {fleetCostWorkshopSource} from './fleetCostWorkshopSource.ts';

// Only posted client-side payment/refund movements, not estimates, held funds,
// order completion or performer payouts. Posting date is not bank value date.
async function readOrderMovements(q:Queryable,context:FleetCostSourceContext){
  const [a,b]=context.periods;
  const rows=await q.query<Evidence>(`
    select 'ledger_entries' as source,l.id::text as "operationId",
      o.client_id::text as "payerId",o.vehicle_id::text as "vehicleId",
      'order_payment' as category,
      to_char(l.created_at at time zone 'Europe/Moscow','YYYY-MM-DD') as date,
      'actual' as kind,(-l.amount::bigint)::text as "amountKopecks"
    from ledger_entries l
    join orders o on o.id=l.order_id
    join vehicles v on v.id=o.vehicle_id and v.owner_id=o.client_id
    where o.client_id=$1 and o.vehicle_id=any($2::uuid[])
      and l.account='client'
      and ((l.kind='payment' and l.amount<0) or (l.kind='refund' and l.amount>0))
      and ((l.created_at >= ($3::date::timestamp at time zone 'Europe/Moscow')
        and l.created_at < ($4::date::timestamp at time zone 'Europe/Moscow'))
        or (l.created_at >= ($5::date::timestamp at time zone 'Europe/Moscow')
        and l.created_at < ($6::date::timestamp at time zone 'Europe/Moscow')))
    order by l.created_at,l.id limit 10001`,
    [context.payerId,context.vehicleIds,a.from,a.toExclusive,b.from,b.toExclusive]);
  if(rows.length>10000)throw Error('Fleet order evidence exceeds report limit');
  return rows;
}
export const fleetCostOrderLedgerSource:FleetCostSource=async(q,context)=>({
  coverage:[{actual:'partial',outstanding:'unavailable'},{actual:'partial',outstanding:'unavailable'}],
  evidence:await readOrderMovements(q,context)
});

// Disjoint posting namespaces, not a proof of cross-register financial
// reconciliation. The combined result must remain partial even when empty.
export const fleetCostPostedSources:FleetCostSource=async(q,context)=>{
  const order=await readOrderMovements(q,context);
  const workshop=await fleetCostWorkshopSource(q,context);
  if(!workshop||typeof workshop!=='object'||!('evidence' in workshop)||!Array.isArray(workshop.evidence))
    throw Error('Invalid workshop source');
  const evidence=[...order,...workshop.evidence];
  if(evidence.length>10000)throw Error('Combined fleet evidence exceeds report limit');
  return {coverage:[{actual:'partial',outstanding:'unavailable'},
    {actual:'partial',outstanding:'unavailable'}],evidence};
};
