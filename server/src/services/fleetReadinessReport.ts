import { z } from 'zod';
import type { Db, Queryable } from '../db/index.ts';
import { bad, forbidden, type AuthUser } from '../http/router.ts';
import { fleetTechnicalReadiness, type TimeWindow, type FleetMemberWindow, type ReadinessEvidence } from '../domain/fleetTechnicalReadiness.ts';

const dayMs = 86_400_000;
const periodSchema = z.object({
  fromMs: z.number().int().safe().nonnegative(),
  toMs: z.number().int().safe().positive(),
}).strict().refine(p => p.toMs > p.fromMs && p.toMs - p.fromMs <= 366 * dayMs);

// Only a server-side adapter for the canonical, company-scoped evidence
// registry may implement this contract. Never accept these records from HTTP.
// The adapter must use q, not a second connection, for a consistent snapshot.
// Incomplete membership means the denominator cannot be established at all.
export type ReadinessSnapshot =
  | { kind: 'unavailable'; reason: 'membership_unavailable' | 'source_unavailable' }
  | { kind: 'available'; ownerId: string; members: readonly FleetMemberWindow[];
      evidence: readonly ReadinessEvidence[] };
export interface ReadinessSource {
  read(q: Queryable, ownerId: string, period: TimeWindow): Promise<ReadinessSnapshot>;
}
export class FleetReadinessReport {
  constructor(private readonly db: Db, private readonly source?: ReadinessSource,
    private readonly clock: () => number = Date.now) {}

  async read(actor: AuthUser, input: unknown) {
    if (actor.status !== 'active' || actor.owner_id || !actor.roles.includes('client') || actor.roles.includes('driver'))
      throw forbidden('Отчёт доступен владельцу автопарка');
    const parsed = periodSchema.safeParse(input);
    if (!parsed.success || parsed.data.toMs > this.clock())
      throw bad('invalid_period', 'Выберите прошедший период не длиннее 366 дней');
    const period = parsed.data;
    return this.db.tx(async q => {
      await q.query('set transaction isolation level repeatable read read only');
      const owner = await q.one<{ id: string }>(
        `select id from users where id=$1 and status='active'
          and 'client'=any(roles) and not ('driver'=any(roles)) and owner_id is null
          and deleted_at is null and delete_requested_at is null and admin_preview_until is null`, [actor.id]);
      if (!owner || owner.id !== actor.id) throw forbidden();
      const scope = { ownerId: owner.id, period };
      const unavailable = (reason: 'membership_unavailable' | 'source_unavailable') =>
        ({ ...scope, status: 'unavailable' as const, reason, report: null });
      if (!this.source) return unavailable('source_unavailable');
      const snapshot = await this.source.read(q, owner.id, period);
      if (snapshot.kind === 'unavailable') return unavailable(snapshot.reason);
      if (snapshot.ownerId !== owner.id) throw forbidden('Несовпадение области отчёта');
      // Bounded input; never truncate a snapshot and present it as complete.
      if (snapshot.members.length > 50_000 || snapshot.evidence.length > 100_000)
        return unavailable('source_unavailable');
      const report = fleetTechnicalReadiness(period, snapshot.members, snapshot.evidence);
      return { ...scope, status: 'available' as const, reason: null, report };
    });
  }
}
