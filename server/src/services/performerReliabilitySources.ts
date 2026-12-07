import type { Queryable } from '../db/index.ts';

export type ReliabilitySource = {
  source: 'dispute' | 'warranty';
  sourceId: string;
  orderId: string;
  caseRootId: string;
  sourceStatus: string;
  currentDecision: string | null;
  decidedAt: Date | null;
  createdAt: Date;
};
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Internal inventory, not an adjudication or completeness assertion.
 * A price dispute, settlement, remedy or negative review alone never proves
 * a serious at-fault violation. Do not feed these rows into assessPerformerReliability
 * without explicit authorized classification, appeal linkage and coverage.
 * No private descriptions, notes, customer identities or financial values.
 */
export async function readReliabilitySources(db: Queryable, performerId: string, limit = 100) {
  if (typeof performerId !== 'string' || !uuid.test(performerId) ||
      !Number.isSafeInteger(limit) || limit < 1 || limit > 200)
    throw new RangeError('invalid reliability source query');
  const rows = await db.query<ReliabilitySource>(
    `select * from (
       select 'dispute'::text as source, m.id as "sourceId", o.id as "orderId",
         coalesce(o.case_root_id,o.id) as "caseRootId", m.status as "sourceStatus",
         case when m.status='resolved' then m.decision end as "currentDecision",
         case when m.status='resolved' then m.decided_at end as "decidedAt",
         m.created_at as "createdAt"
       from mod_cases m join orders o on o.id=m.order_id
       where m.kind='dispute' and m.target_id=$1 and o.performer_id=$1
       union all
       select 'warranty'::text, w.id, w.order_id, w.case_root_id, w.status,
         case when w.status='decision_recorded' then w.decision end,
         case when w.status='decision_recorded' then w.decided_at end, w.created_at
       from warranty_claims w join orders o on o.id=w.order_id
       where w.performer_id=$1 and o.performer_id=$1
     ) sources order by "createdAt" desc, source, "sourceId" limit $2`,
    [performerId,limit+1]);
  return {
    status: 'classification_required' as const,
    completeEvidence: false as const,
    truncated: rows.length > limit,
    sources: rows.slice(0,limit),
  };
}
