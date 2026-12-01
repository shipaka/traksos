import type {Queryable} from '../db/index.ts';
import type {buildVehicleTechnicalHistory} from '../domain/vehicleTechnicalHistory.ts';
import {collectHistoryPostingRefs,projectHistoryPostingDetails,type CanonicalPosting} from '../domain/vehicleHistoryPostingDetails.ts';
type History=ReturnType<typeof buildVehicleTechnicalHistory>;
type SqlRow=Omit<CanonicalPosting,'postedAtMs'>&{postedAtMs:string|number};
/** Call only inside the authorized technical history read transaction.
 * Source linkage has already been checked by the history authority. Never
 * accept arbitrary operation IDs via HTTP. Same posting predicates and signs
 * as fleetCostOrderLedgerSource / fleetCostWorkshopSource (#344). */
export async function readVehicleHistoryPostingDetails(q:Queryable,h:History,payerId:string){
  const refs=collectHistoryPostingRefs(h);
  if(h.coverage.postings==='unavailable')return projectHistoryPostingDetails(h,payerId,[]);
  const orderIds=refs.filter(r=>r.source==='ledger_entries').map(r=>r.operationId);
  const stoIds=refs.filter(r=>r.source==='service_payment_events').map(r=>r.operationId);
  const order=orderIds.length?await q.query<SqlRow>(`
    select 'ledger_entries' as source,l.id::text as "operationId",
      o.client_id::text as "payerId",o.vehicle_id::text as "vehicleId",
      floor(extract(epoch from l.created_at)*1000)::bigint::text as "postedAtMs",
      l.kind as movement,(-l.amount::bigint)::text as "amountKopecks"
    from ledger_entries l join orders o on o.id=l.order_id
    join vehicles v on v.id=o.vehicle_id and v.owner_id=o.client_id
    where o.client_id=$1 and o.vehicle_id=$2 and l.id=any($3::uuid[])
      and l.account='client' and ((l.kind='payment' and l.amount<0) or (l.kind='refund' and l.amount>0))
      and l.created_at<=to_timestamp($4::double precision/1000)
    order by l.id limit 10001`,[payerId,h.vehicleId,orderIds,h.asOfMs]):[];
  const sto=stoIds.length?await q.query<SqlRow>(`
    select 'service_payment_events' as source,e.id::text as "operationId",
      s.client_id::text as "payerId",s.vehicle_id::text as "vehicleId",
      floor(extract(epoch from e.created_at)*1000)::bigint::text as "postedAtMs",
      e.kind as movement,(case when e.kind='refund' then -e.amount::bigint else e.amount::bigint end)::text as "amountKopecks"
    from service_payment_events e join service_bookings s on s.id=e.booking_id
    join vehicles v on v.id=s.vehicle_id and v.owner_id=s.client_id
    where s.client_id=$1 and s.vehicle_id=$2 and e.id=any($3::uuid[])
      and e.kind in ('receipt','refund') and e.amount>0
      and e.created_at<=to_timestamp($4::double precision/1000)
    order by e.id limit 10001`,[payerId,h.vehicleId,stoIds,h.asOfMs]):[];
  return projectHistoryPostingDetails(h,payerId,[...order,...sto].map(r=>({...r,postedAtMs:Number(r.postedAtMs)})));
}
