import { z } from 'zod';
import type { Queryable } from '../db/index.ts';

const uuid = z.string().uuid().transform(value => value.toLowerCase());

export type TowServiceHandoffScope = {
  caseId: string;
  towOrderId: string;
  serviceBookingId: string;
  vehicleId: string;
  centerId: string;
  recipientId: string;
  payerId: string;
  towPerformerId: string;
  recommendationId: string;
};

/**
 * Internal PostgreSQL-only scope resolver. Caller MUST use a single db.tx()
 * transaction and derive actorId from the authenticated non-preview session.
 * The locks keep the joined canonical facts stable until that transaction ends.
 * An approved continuation is NOT consent to share the handoff. Before any
 * disclosure, separately establish its active basis, exact approved destination
 * and revision under the same transaction; never expose this internal scope.
 */
export async function resolveTowServiceHandoffScope(
  q: Queryable, actorId: string, bookingId: string, towOrderId: string,
  authority: 'recipient' | 'payer' | 'tow' = 'recipient',
): Promise<TowServiceHandoffScope | null> {
  const actor = uuid.parse(actorId);
  const booking = uuid.parse(bookingId);
  const tow = uuid.parse(towOrderId);
  if (authority !== 'recipient' && authority !== 'payer' && authority !== 'tow') throw new Error('invalid_handoff_authority');
  return q.one<TowServiceHandoffScope>(
    `select root.id as "caseId", o.id as "towOrderId",
        b.id as "serviceBookingId", v.id as "vehicleId",
        c.id as "centerId", recipient.id as "recipientId",
        payer.id as "payerId", driver.id as "towPerformerId",
        r.id as "recommendationId"
      from service_bookings b
      join service_centers c on c.id=b.center_id
      join users recipient on recipient.id=c.owner_id
      join order_continuation_recommendations r on r.id=b.continuation_recommendation_id
      join orders o on o.id=r.source_order_id
      join orders root on root.id=coalesce(o.case_root_id,o.id)
      join vehicles v on v.id=b.vehicle_id
      join users payer on payer.id=b.client_id
      join users driver on driver.id=o.performer_id
      where b.id=$1 and o.id=$2 and ${authority === 'payer' ? 'payer.id' : authority === 'tow' ? 'driver.id' : 'recipient.id'}=$3
        and b.id<>o.id and b.arrival='tow'
        and b.status in ('expected','arrived','diagnostics','in_work','waiting_part','agreeing','ready','invoiced')
        and c.verification='approved'
        and recipient.status='active' and 'service'=any(recipient.roles)
        and recipient.admin_preview_until is null
        and recipient.deleted_at is null and recipient.delete_requested_at is null
        and o.service='tow' and o.status in ('accepted','en_route','arrived','working','awaiting_confirmation','completed')
        and driver.status='active' and 'tow'=any(driver.roles)
        and driver.admin_preview_until is null
        and driver.deleted_at is null and driver.delete_requested_at is null
        and r.target_kind='sto' and r.status='approved' and r.decided_at is not null
        and r.suggested_by=driver.id and r.decided_by=payer.id
        and r.client_id=payer.id and o.client_id=payer.id and root.client_id=payer.id
        and payer.status='active' and 'client'=any(payer.roles) and payer.owner_id is null
        and payer.admin_preview_until is null
        and payer.deleted_at is null and payer.delete_requested_at is null
        and b.case_root_id=root.id and o.vehicle_id=v.id and v.owner_id=payer.id
        and (root.vehicle_id is null or root.vehicle_id=v.id)
      for share of b,c,recipient,r,o,root,v,payer,driver`,
    [booking,tow,actor],
  );
}
