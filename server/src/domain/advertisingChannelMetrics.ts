import {z} from 'zod';

const count = z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER).nullable();
const signedMoney = z.string().regex(/^(?:0|-?[1-9][0-9]{0,17})$/);
const costMoney = z.string().regex(/^(?:0|[1-9][0-9]{0,17})$/);
const campaignId = z.string().uuid().refine(v => v === v.toLowerCase());
const bucket = z.union([z.literal('direct'), z.literal('unknown'), campaignId]);
const rowSchema = z.object({
  bucket, visits: count, registrations: count, submittedOrders: count,
  paidOrders: count, netCommissionKopecks: signedMoney.nullable(),
  adCostKopecks: costMoney.nullable(),
}).strict();
type InputRow = z.infer<typeof rowSchema>;
export type AdvertisingChannelMetrics = InputRow & {
  /** Net platform commission / advertising spend, not gross turnover or profit. */
  netCommissionToAdSpend: string | null;
};

/** Four fractional decimal places, half away from zero, without floating point.
 * Unknown inputs and zero spend do not have a defined ratio. */
function ratio(net: string | null, cost: string | null): string | null {
  if (net === null || cost === null || cost === '0') return null;
  const value = BigInt(net), denominator = BigInt(cost);
  const magnitude = value < 0n ? -value : value;
  const rounded = (magnitude * 10000n * 2n + denominator) / (denominator * 2n);
  const sign = value < 0n && rounded !== 0n ? '-' : '';
  return sign + (rounded / 10000n).toString() + '.' + (rounded % 10000n).toString().padStart(4, '0');
}

/** Internal, not an ingestion endpoint. A trusted upstream adapter must provide
 * same-period, RUB-denominated, deduplicated and bot/test/opt-out filtered
 * aggregates using one approved attribution policy. The caller supplies the
 * registered opaque campaign IDs. This module does not infer attribution,
 * count unique customers, join payments or authorize access.
 * Null means missing/incomplete evidence; zero means measured zero.
 * Counts describe events in the report period, not a common acquisition cohort.
 * No cross-channel totals or funnel/CAC estimates are manufactured.
 * Apply admin ACL and disclosure policy before external presentation. */
export function calculateAdvertisingChannelMetrics(
  rows: unknown, registeredCampaignIds: unknown,
): AdvertisingChannelMetrics[] {
  const allowed = z.array(campaignId).max(10000).safeParse(registeredCampaignIds);
  const parsed = z.array(rowSchema).max(10002).safeParse(rows);
  if (!allowed.success || !parsed.success) throw new Error('Invalid advertising aggregate');
  const registry = new Set(allowed.data);
  if (registry.size !== allowed.data.length) throw new Error('Duplicate campaign registry entry');
  const seen = new Set<string>();
  return parsed.data.map(row => {
    if (row.bucket !== 'direct' && row.bucket !== 'unknown' && !registry.has(row.bucket))
      throw new Error('Unregistered advertising campaign');
    if (seen.has(row.bucket)) throw new Error('Duplicate advertising aggregate');
    seen.add(row.bucket);
    return {...row, netCommissionToAdSpend: ratio(row.netCommissionKopecks, row.adCostKopecks)};
  }).sort((a,b) => a.bucket < b.bucket ? -1 : a.bucket > b.bucket ? 1 : 0);
}
