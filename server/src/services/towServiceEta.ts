import { z } from 'zod';
import type { Db, Queryable } from '../db/index.ts';
import { requireTowServiceDisclosure } from './towServiceDisclosure.ts';

const uuid = z.string().uuid().transform(v => v.toLowerCase());
const updateSchema = z.object({
  requestId: uuid,
  expectedRevision: z.number().int().min(0).max(2147483646),
  estimatedArrivalAt: z.string().datetime().nullable(),
}).strict();

type Revision = {
  id: string; disclosure_id: string; revision: number; actor_id: string;
  observed_at: Date; estimated_arrival_at: Date | null;
};

async function canonicalReceipt(q: Queryable, booking: string, tow: string) {
  // The consent resolver holds share locks on the same canonical rows.
  const row = await q.one<{ arrived_at: Date | null; booking_status: string; tow_status: string }>(
    'select b.arrived_at,b.status as booking_status,o.status as tow_status from service_bookings b,orders o where b.id=$1 and o.id=$2',
    [booking,tow]);
  if (!row) throw new Error('handoff_scope_unavailable');
  return row;
}
async function latest(q: Queryable, basis: string) {
  return q.one<Revision>(
    'select * from tow_service_eta_revisions where disclosure_id=$1 order by revision desc limit 1',
    [basis]);
}
const iso = (v: Date | null) => v === null ? null : new Date(v).toISOString();

/** Internal PG-only service. Routes must supply authenticated non-preview actor IDs.
 * ETA is a manual estimate, never a guarantee. No delivery or repair mutation.
 * The current disclosure advisory lock serializes ETA writes, reads and revocation.
 */
export class TowServiceEta {
  constructor(private db: Db, private now: () => Date) {}

  private pg() {
    if (this.db.driver !== 'pg') throw new Error('handoff_pg_required');
  }

  async update(actorId: string, bookingId: string, towOrderId: string, input: unknown) {
    this.pg();
    const actor = uuid.parse(actorId), booking = uuid.parse(bookingId), tow = uuid.parse(towOrderId);
    const p = updateSchema.parse(input);
    const estimated = p.estimatedArrivalAt === null ? null : new Date(p.estimatedArrivalAt);
    if (estimated !== null && !Number.isFinite(estimated.getTime())) throw new Error('handoff_invalid_eta');
    return this.db.tx(async q => {
      const { basisId } = await requireTowServiceDisclosure(q, actor, booking, tow, 'tow');
      const prior = await q.one<Revision>('select * from tow_service_eta_revisions where id=$1', [p.requestId]);
      if (prior) {
        if (prior.disclosure_id !== basisId || prior.actor_id !== actor ||
            prior.revision !== p.expectedRevision + 1 || iso(prior.estimated_arrival_at) !== iso(estimated))
          throw new Error('handoff_eta_request_conflict');
        return { revision: prior.revision, observedAt: iso(prior.observed_at) };
      }
      const state = await canonicalReceipt(q, booking, tow);
      if (state.arrived_at || state.booking_status !== 'expected' ||
          !['accepted','en_route','arrived','working'].includes(state.tow_status))
        throw new Error('handoff_eta_closed');
      const current = await latest(q, basisId);
      if ((current?.revision ?? 0) !== p.expectedRevision) throw new Error('handoff_eta_stale_revision');
      const now = this.now();
      if (!Number.isFinite(now.getTime()) || (current && now.getTime() < new Date(current.observed_at).getTime()) ||
          (estimated && estimated.getTime() < now.getTime()))
        throw new Error('handoff_invalid_eta');
      const revision = p.expectedRevision + 1;
      await q.query(
        'insert into tow_service_eta_revisions(id,disclosure_id,revision,actor_id,observed_at,estimated_arrival_at) values($1,$2,$3,$4,$5,$6)',
        [p.requestId,basisId,revision,actor,now,estimated]);
      await q.query('insert into audit_log(actor_id,action,target,data) values($1,$2,$3,$4)',
        [actor,'tow_service.eta_updated',basisId,{revision,withdrawn:estimated === null}]);
      return { revision, observedAt: now.toISOString() };
    });
  }

  async read(recipientId: string, bookingId: string, towOrderId: string, authority: 'recipient' | 'tow' = 'recipient') {
    this.pg();
    const actor = uuid.parse(recipientId), booking = uuid.parse(bookingId), tow = uuid.parse(towOrderId);
    return this.db.tx(async q => {
      const { basisId } = await requireTowServiceDisclosure(q, actor, booking, tow, authority);
      const state = await canonicalReceipt(q, booking, tow);
      const current = await latest(q, basisId);
      const now = this.now();
      if (!Number.isFinite(now.getTime())) throw new Error('handoff_invalid_time');
      // Only an actual recorded STO check-in counts as receipt, not tow status.
      const receipt = state.arrived_at ? { receivedAt: iso(state.arrived_at) } : null;
      const eta = !receipt && state.booking_status === 'expected' &&
        ['accepted','en_route','arrived','working'].includes(state.tow_status) && current?.estimated_arrival_at
        ? { estimatedArrivalAt: iso(current.estimated_arrival_at), observedAt: iso(current.observed_at),
            guaranteed: false as const, elapsed: new Date(current.estimated_arrival_at).getTime() < now.getTime() }
        : null;
      await q.query('insert into audit_log(actor_id,action,target,data) values($1,$2,$3,$4)',
        [actor,'tow_service.eta_read',basisId,{revision:current?.revision ?? 0,authority}]);
      return { bookingId: booking, towOrderId: tow, revision: current?.revision ?? 0, eta, receipt };
    });
  }
}
