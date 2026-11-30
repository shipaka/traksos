// Internal, advisory only. A snapshot cannot authorize a subsequent transfer.
import type { Queryable } from '../db/index.ts';
import { ids } from './fleetOrganizationInvitations.ts';
import { notFound } from '../http/router.ts';

const keys=['driver_assigned','open_orders','open_bookings','open_vehicle_requests',
  'planned_intents','open_reservations','open_shop_orders','open_deliveries',
  'warranty_review','warranty_rework','unresolved_payment','unresolved_refund',
  'unresolved_capture','unresolved_cancel','unresolved_create','unresolved_payout'] as const;
type Blocker=typeof keys[number];
type Row=Record<Blocker,boolean>;

export async function readFleetVehicleTransferPreflight(q:Queryable,ownerId:string,vehicleId:string){
  ids(ownerId,vehicleId);
  const row=await q.one<Row>(`
    with car as (
      select v.id,v.driver_id from vehicles v join users u on u.id=v.owner_id
      where v.id=$2 and v.owner_id=$1 and u.status='active' and u.deleted_at is null
        and u.delete_requested_at is null and u.admin_preview_until is null
        and u.roles=array['client']::text[] and u.owner_id is null
    ), roots as (
      select coalesce(o.case_root_id,o.id) as id from orders o join car on o.vehicle_id=car.id
      union
      select b.case_root_id from service_bookings b join car on b.vehicle_id=car.id where b.case_root_id is not null
      union
      select coalesce(o.case_root_id,o.id) from service_bookings b join car on b.vehicle_id=car.id
        join orders o on o.id=b.from_order_id
    ), linked_orders as (
      select o.id,o.status from orders o join roots r on coalesce(o.case_root_id,o.id)=r.id
    ), linked_bookings as (
      select b.id,b.status from service_bookings b cross join car
      where b.vehicle_id=car.id or b.case_root_id in (select id from roots)
        or b.from_order_id in (select id from linked_orders)
    ), intents as (
      select p.id,p.status from planned_order_intents p join car on p.vehicle_id=car.id
    ), shop as (
      select s.id,s.status from shop_orders s where s.order_id in (select id from linked_orders)
    )
    select car.driver_id is not null as driver_assigned,
      exists(select 1 from linked_orders where status not in ('completed','cancelled')) as open_orders,
      exists(select 1 from linked_bookings where status not in ('closed','declined','cancelled')) as open_bookings,
      exists(select 1 from vehicle_service_requests r where r.vehicle_id=car.id
        and r.status not in ('completed','rejected','cancelled')) as open_vehicle_requests,
      exists(select 1 from intents where status not in ('rejected')) as planned_intents,
      exists(select 1 from performer_time_reservations r where
        (r.order_id in (select id from linked_orders) or r.planned_intent_id in (select id from intents))
        and r.status not in ('cancelled','completed')) as open_reservations,
      exists(select 1 from shop where status not in ('done','cancelled')) as open_shop_orders,
      exists(select 1 from shop_courier_deliveries d where d.shop_order_id in (select id from shop)
        and d.status not in ('received','cancelled')) as open_deliveries,
      exists(select 1 from warranty_claims w where
        (w.order_id in (select id from linked_orders) or w.case_root_id in (select id from roots))
        and (w.status<>'decision_recorded' or w.decision is distinct from 'not_fault')) as warranty_review,
      exists(select 1 from warranty_rework_jobs w where
        (w.original_order_id in (select id from linked_orders) or w.case_root_id in (select id from roots))
        and w.status not in ('declined','client_declined','client_confirmed')) as warranty_rework,
      exists(select 1 from payments p where p.order_id in (select id from linked_orders)
        and p.status in ('created','pending','held')) as unresolved_payment,
      exists(select 1 from payment_refund_requests r join payments p on p.id=r.payment_id
        where p.order_id in (select id from linked_orders) and r.status not in ('succeeded','failed')) as unresolved_refund,
      exists(select 1 from payment_capture_intents i where i.order_id in (select id from linked_orders)
        and i.status<>'settled') as unresolved_capture,
      exists(select 1 from payment_cancel_intents i where i.order_id in (select id from linked_orders)
        and i.status<>'settled') as unresolved_cancel,
      exists(select 1 from payment_create_intents i where i.order_id in (select id from linked_orders)
        and i.status not in ('ready','abandoned')) as unresolved_create,
      exists(select 1 from payouts p where p.order_id in (select id from linked_orders)
        and p.status<>'paid') as unresolved_payout
    from car`,[ownerId,vehicleId]);
  if(!row)throw notFound();
  // Do not expose underlying claims, amounts, account IDs, or bank references.
  // No blockers does not establish legal title, settled accounts, coverage of
  // unlinked shop orders or complete case evidence, nor prevent concurrent work.
  return {blockers:keys.filter(k=>row[k]!==false),coverage:'linked_records_only' as const,
    transferAuthorized:false as const,requiresFreshReview:true as const};
}
