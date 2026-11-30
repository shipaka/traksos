import { createHash } from 'node:crypto';
import { z } from 'zod';
import type { Db, Queryable } from '../db/index.ts';
import { resolveTowServiceHandoffScope } from './towServiceHandoffScope.ts';

const uuid = z.string().uuid().transform(v => v.toLowerCase());
const fingerprint = z.string().regex(/^[a-f0-9]{64}$/);
type Decision = {
  id: string; booking_id: string; tow_order_id: string; payer_id: string;
  recipient_id: string; scope_hash: string; granted_at: Date; revoked_at: Date | null;
};

async function lockBooking(q: Queryable, bookingId: string) {
  await q.query('select pg_advisory_xact_lock(hashtext($1))', ['tow-disclosure:' + bookingId]);
}

export async function currentScope(q: Queryable, actor: string, booking: string, tow: string,
  authority: 'payer' | 'recipient' | 'tow') {
  const s = await resolveTowServiceHandoffScope(q, actor, booking, tow, authority);
  if (!s) throw new Error('handoff_scope_unavailable');
  // The preceding resolver holds share locks on both canonical rows.
  const points = await q.one<{ destination: string | null; address: string | null; accepted_at: Date | null }>(
    'select o.destination,c.address,o.accepted_at from orders o,service_centers c where o.id=$1 and c.id=$2',
    [s.towOrderId, s.centerId]);
  // Fail closed until there is an approved canonical location identifier.
  // No fuzzy matching, geocoding, or use of arbitrary user-supplied addresses here.
  const destination = points?.destination?.trim();
  if (!destination || destination !== points?.address?.trim() || !points?.accepted_at)
    throw new Error('handoff_destination_unconfirmed');
  const hash = createHash('sha256').update(JSON.stringify([
    'tow-disclosure-v1', s.caseId, s.towOrderId, s.serviceBookingId, s.vehicleId,
    s.centerId, s.recipientId, s.payerId, s.towPerformerId, s.recommendationId,
    new Date(points.accepted_at).toISOString(), destination,
  ])).digest('hex');
  return { scope: s, hash };
}

/** Internal only. The eventual route MUST derive the actor from a real
 * authenticated non-preview session and obtain explicit informed consent.
 * A matching hash is a concurrency guard, not proof of consent by itself.
 */
export class TowServiceDisclosure {
  constructor(private db: Db, private now: () => Date) {}

  private pg() {
    if (this.db.driver !== 'pg') throw new Error('handoff_pg_required');
  }

  async preview(payerId: string, bookingId: string, towOrderId: string) {
    this.pg();
    return this.db.tx(async q => {
      const { scope, hash } = await currentScope(q, uuid.parse(payerId),
        uuid.parse(bookingId), uuid.parse(towOrderId), 'payer');
      const active = await q.one<Decision>('select * from tow_service_disclosures where booking_id=$1 and payer_id=$2 and revoked_at is null', [scope.serviceBookingId,scope.payerId]);
      return { activeDecision: active ? { id: active.id, matchesScope: active.scope_hash === hash } : null,
        bookingId: scope.serviceBookingId, towOrderId: scope.towOrderId,
        centerId: scope.centerId, recipientId: scope.recipientId, scopeHash: hash };
    });
  }

  async grant(payerId: string, bookingId: string, towOrderId: string, decisionId: string,
    expectedScopeHash: string, explicitConsent: true) {
    this.pg();
    const payer = uuid.parse(payerId), booking = uuid.parse(bookingId), tow = uuid.parse(towOrderId);
    const id = uuid.parse(decisionId), expected = fingerprint.parse(expectedScopeHash);
    z.literal(true).parse(explicitConsent);
    return this.db.tx(async q => {
      await lockBooking(q, booking);
      const { scope, hash } = await currentScope(q, payer, booking, tow, 'payer');
      if (hash !== expected) throw new Error('handoff_scope_changed');
      const prior = await q.one<Decision>('select * from tow_service_disclosures where id=$1', [id]);
      if (prior) {
        if (prior.payer_id !== payer || prior.booking_id !== booking || prior.tow_order_id !== tow ||
            prior.recipient_id !== scope.recipientId || prior.scope_hash !== hash || prior.revoked_at)
          throw new Error('handoff_decision_conflict');
        return { id, granted: true as const };
      }
      if (await q.one('select id from tow_service_disclosures where booking_id=$1 and revoked_at is null', [booking]))
        throw new Error('handoff_active_decision_exists');
      await q.query('insert into tow_service_disclosures(id,booking_id,tow_order_id,payer_id,recipient_id,scope_hash,granted_at) values($1,$2,$3,$4,$5,$6,$7)',
        [id, booking, tow, payer, scope.recipientId, hash, this.now()]);
      await q.query('insert into audit_log(actor_id,action,target,data) values($1,$2,$3,$4)',
        [payer, 'tow_service.disclosure_granted', id, { bookingId: booking }]);
      return { id, granted: true as const };
    });
  }

  async revoke(payerId: string, decisionId: string) {
    this.pg();
    const payer = uuid.parse(payerId), id = uuid.parse(decisionId);
    return this.db.tx(async q => {
      // Revocation remains possible even if the original booking or vehicle scope changed.
      const first = await q.one<Decision>('select * from tow_service_disclosures where id=$1 and payer_id=$2', [id,payer]);
      if (!first) throw new Error('handoff_decision_unavailable');
      await lockBooking(q, first.booking_id);
      const owner = await q.one("select id from users where id=$1 and status='active' and 'client'=any(roles) and owner_id is null and admin_preview_until is null and deleted_at is null and delete_requested_at is null for share", [payer]);
      if (!owner) throw new Error('handoff_decision_unavailable');
      const row = await q.one<Decision>('select * from tow_service_disclosures where id=$1 and payer_id=$2 for update', [id,payer]);
      if (!row) throw new Error('handoff_decision_unavailable');
      if (!row.revoked_at) {
        await q.query('update tow_service_disclosures set revoked_at=$2 where id=$1', [id,this.now()]);
        await q.query('insert into audit_log(actor_id,action,target,data) values($1,$2,$3,$4)',
          [payer, 'tow_service.disclosure_revoked', id, { bookingId: row.booking_id }]);
      }
      return { id, revoked: true as const };
    });
  }
}

/** Same transaction as eventual projection/audit, never a standalone public
 * endpoint. The advisory lock prevents concurrent revoke until transaction end.
 */
export async function requireTowServiceDisclosure(q: Queryable, recipientId: string,
  bookingId: string, towOrderId: string, authority: 'recipient' | 'tow' | 'payer' = 'recipient') {
  if (authority !== 'recipient' && authority !== 'tow' && authority !== 'payer') throw new Error('invalid_handoff_authority');
  const actor = uuid.parse(recipientId), booking = uuid.parse(bookingId), tow = uuid.parse(towOrderId);
  await lockBooking(q, booking);
  const { scope, hash } = await currentScope(q, actor, booking, tow, authority);
  const row = await q.one<Decision>(
    'select * from tow_service_disclosures where booking_id=$1 and tow_order_id=$2 and payer_id=$3 and recipient_id=$4 and scope_hash=$5 and revoked_at is null for share',
    [booking,tow,scope.payerId,scope.recipientId,hash]);
  if (!row) throw new Error('handoff_disclosure_not_granted');
  return { scope, basisId: row.id };
}
