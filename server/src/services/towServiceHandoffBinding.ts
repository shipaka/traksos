import { z } from 'zod';
import type { Db } from '../db/index.ts';
import { currentScope, requireTowServiceDisclosure } from './towServiceDisclosure.ts';

const id = z.string().uuid().transform(v => v.toLowerCase());
export type BindingRole = 'client' | 'tow' | 'service';
export type BindingSource = 'order' | 'booking';
const unavailable = new Set(['handoff_scope_unavailable', 'handoff_destination_unconfirmed',
  'handoff_disclosure_not_granted']);
type Pair = { bookingId: string; towOrderId: string };

/** Discover the single canonical pair for an existing detail screen.
 * Not a search/catalogue: no data before live authorization, no arbitrary
 * destination matching, and no guessing when multiple candidates exist.
 * Payer can discover the consent screen; the other two roles need consent.
 */
export class TowServiceHandoffBinding {
  constructor(private db: Db) {}

  async read(actorId: string, role: BindingRole, source: BindingSource, sourceId: string) {
    if (this.db.driver !== 'pg') throw new Error('handoff_pg_required');
    const actor = id.parse(actorId), target = id.parse(sourceId);
    if (!['client','tow','service'].includes(role) || !['order','booking'].includes(source))
      throw new Error('handoff_invalid_binding');
    if ((role === 'tow' && source !== 'order') || (role === 'service' && source !== 'booking')) return null;
    return this.db.tx(async q => {
      // Candidate query is deliberately not authoritative. The existing
      // scope validator rechecks all current relationships under row locks.
      const pairs = await q.query<Pair>(`
        select b.id as "bookingId", o.id as "towOrderId"
        from service_bookings b
        join order_continuation_recommendations r on r.id=b.continuation_recommendation_id
        join orders o on o.id=r.source_order_id
        join service_centers c on c.id=b.center_id
        where ${source === 'order' ? 'o.id' : 'b.id'}=$1
          and ${role === 'client' ? 'b.client_id' : role === 'tow' ? 'o.performer_id' : 'c.owner_id'}=$2
          and o.service='tow' and b.arrival='tow' and r.target_kind='sto' and r.status='approved'
          and b.status in ('expected','arrived','diagnostics','in_work','waiting_part','agreeing','ready','invoiced')
        order by b.id limit 2`, [target, actor]);
      if (pairs.length !== 1) return null;
      const pair = pairs[0];
      try {
        const { scope } = role === 'client'
          ? await currentScope(q, actor, pair.bookingId, pair.towOrderId, 'payer')
          : await requireTowServiceDisclosure(q, actor, pair.bookingId, pair.towOrderId,
              role === 'tow' ? 'tow' : 'recipient');
        const center = await q.one<{name:string;address:string}>(
          'select name,address from service_centers where id=$1', [scope.centerId]);
        if (!center?.name?.trim() || !center.address?.trim()) return null;
        await q.query('insert into audit_log(actor_id,action,target,data) values($1,$2,$3,$4)',
          [actor,'tow_service.binding_read',scope.serviceBookingId,{role}]);
        // Only panel binding data. No payer/recipient identifiers, contacts,
        // financial details, free-text fault description or document fields.
        return { bookingId: scope.serviceBookingId, towOrderId: scope.towOrderId,
          centerId: scope.centerId, centerName: center.name, centerAddress: center.address };
      } catch (e) {
        if (e instanceof Error && unavailable.has(e.message)) return null;
        throw e;
      }
    });
  }
}
