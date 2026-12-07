import { z } from 'zod';

// Recommendations only. No price, stock, compatibility or procurement claims.
const id = z.string().uuid().transform(value => value.toLowerCase());
const revision = z.number().int().min(1).max(2147483647);
const row = z.object({
  id, vehicleId: id,
  name: z.string().trim().min(1).max(160),
  article: z.string().trim().min(1).max(80).optional(),
  quantity: z.number().int().min(1).max(10000),
  purpose: z.string().trim().min(1).max(500),
}).strict();
const proposal = z.object({
  id, orderId: id, revision, rows: z.array(row).min(1).max(100),
}).strict();
const review = z.object({
  proposalId: id, revision,
  rows: z.array(z.object({ id, decision: z.enum(['accept', 'reject']) }).strict()).min(1).max(100),
}).strict();

export type PartsRecommendation = z.infer<typeof proposal>;
export type PartsRecommendationReview = z.infer<typeof review>;

/** Context MUST be resolved server-side from an authorized order, not from request data. */
export function validatePartsRecommendation(input: unknown, context: {
  orderId: string; allowedVehicleIds: readonly string[];
}): PartsRecommendation {
  const parsed = proposal.parse(input);
  if (parsed.orderId !== id.parse(context.orderId)) throw new Error('wrong_order');
  const vehicles = new Set(context.allowedVehicleIds.map(value => id.parse(value)));
  const seen = new Set<string>();
  for (const item of parsed.rows) {
    if (!vehicles.has(item.vehicleId)) throw new Error('wrong_vehicle');
    if (seen.has(item.id)) throw new Error('duplicate_row');
    seen.add(item.id);
  }
  return parsed;
}

/** Use an immutable stored current revision under a transaction in the future service.
 * This function does not establish actor authority, create an order or accept a price.
 */
export function validatePartsRecommendationReview(
  input: unknown, current: PartsRecommendation,
): PartsRecommendationReview {
  const parsed = review.parse(input);
  if (parsed.proposalId !== current.id || parsed.revision !== current.revision) {
    throw new Error('stale_recommendation');
  }
  const expected = new Set(current.rows.map(item => item.id));
  for (const item of parsed.rows) {
    if (!expected.delete(item.id)) throw new Error('unknown_or_duplicate_row');
  }
  if (expected.size !== 0) throw new Error('missing_row_decision');
  return parsed;
}
