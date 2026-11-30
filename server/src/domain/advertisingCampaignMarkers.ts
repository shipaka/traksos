import {z} from 'zod';

// Only pre-registered, nonpersonal technical labels are eligible. Do not place
// customer identifiers, secrets or contact details in campaign configuration.
const marker = z.string().regex(/^[a-z0-9][a-z0-9_-]{0,47}$/);
const tuple = z.object({
  source: marker, medium: marker, campaign: marker,
}).strict();
const registration = tuple.extend({
  campaignId: z.string().uuid().refine(v => v === v.toLowerCase()),
}).strict();
type Tuple = z.infer<typeof tuple>;
const key = (v: Tuple) => JSON.stringify([v.source, v.medium, v.campaign]);

const evidenceSchema = z.discriminatedUnion('kind', [
  z.object({kind: z.literal('markers'), markers: tuple}).strict(),
  z.object({kind: z.literal('direct')}).strict(),
  z.object({kind: z.literal('unknown')}).strict(),
]);
export type CampaignSource = string | null;

/** The adapter must supply a trusted, explicit consent/exclusion decision and
 * classify missing/referrer evidence conservatively. 'direct' is an explicit
 * adapter signal, never inferred from an empty or invalid marker tuple.
 * Marker matches are low-trust source labels, not proof of acquisition or
 * eligibility for referral rewards. No URL parsing, IO or attribution window. */
export function createAdvertisingCampaignResolver(registry: unknown) {
  const parsed = z.array(registration).max(10000).safeParse(registry);
  if (!parsed.success) throw new Error('Invalid campaign marker registry');
  const entries = new Map<string, string>();
  for (const row of parsed.data) {
    const id = key(row);
    if (entries.has(id)) throw new Error('Duplicate campaign marker tuple');
    entries.set(id, row.campaignId);
  }
  const campaignIds = Object.freeze([...new Set(entries.values())].sort());
  return Object.freeze({
    campaignIds,
    resolve(allowed: boolean, excluded: boolean, evidence: unknown): CampaignSource {
      // No collection/attribution for a missing or negative trusted decision.
      if (allowed !== true || excluded !== false) return null;
      const parsedEvidence = evidenceSchema.safeParse(evidence);
      if (!parsedEvidence.success) return 'unknown';
      const value = parsedEvidence.data;
      if (value.kind === 'direct') return 'direct';
      if (value.kind === 'unknown') return 'unknown';
      return entries.get(key(value.markers)) ?? 'unknown';
    },
  });
}
