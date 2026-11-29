// #325: an opt-in projection, not a source of geographic or availability data.
// The caller must supply a single region/service/shift, matching period lengths,
// deduplicated real orders and eligible unique providers. null means unobserved.
export type RegionalDemandInput = {
  interest: { comparable: boolean; previousVisits: number | null; currentVisits: number | null };
  demand: { requests: number; observedOutcomes: number; unservedForLack: number; shortageSlaBreaches: number } | null;
  availableUniqueProviders: number | null;
};
export type RegionalDemandPolicy = {
  minVisits: number; minGrowthBps: number; minUnserved: number;
  minShortageSlaBreaches: number; minObservedRequests: number;
};
const count = (n: number) => Number.isSafeInteger(n) && n >= 0;
const positive = (n: number) => count(n) && n > 0;
export function classifyRegionalDemand(input: RegionalDemandInput, policy: RegionalDemandPolicy) {
  if (![policy.minVisits, policy.minGrowthBps, policy.minUnserved, policy.minShortageSlaBreaches, policy.minObservedRequests].every(positive))
    throw new Error('Invalid regional signal policy');
  const { interest, demand, availableUniqueProviders: available } = input;
  const { previousVisits: previous, currentVisits: current } = interest;
  if (typeof interest.comparable !== 'boolean' || [previous, current, available].some(n => n !== null && !count(n)))
    throw new Error('Invalid regional observation');
  if (demand && (![demand.requests, demand.observedOutcomes, demand.unservedForLack, demand.shortageSlaBreaches].every(count) ||
    demand.observedOutcomes > demand.requests || demand.unservedForLack > demand.observedOutcomes || demand.shortageSlaBreaches > demand.requests))
    throw new Error('Invalid demand observation');
  const interestState = !interest.comparable ? 'not_comparable' : previous === null || current === null ? 'unknown' :
    previous === 0 ? 'zero_baseline' : previous < policy.minVisits || current < policy.minVisits ? 'small_sample' : 'comparable';
  const growthPercent = interestState === 'comparable' && previous !== null && current !== null ? (current - previous) / previous * 100 : null;
  const rising = interestState === 'comparable' && previous !== null && current !== null &&
    BigInt(current - previous) * 10000n >= BigInt(previous) * BigInt(policy.minGrowthBps);
  // Confirmed missing-provider outcomes and explicitly shortage-attributed SLA breaches
  // are separate indicators; never add them because they may describe the same order.
  const confirmed = demand !== null && (demand.unservedForLack >= policy.minUnserved || demand.shortageSlaBreaches >= policy.minShortageSlaBreaches);
  const adequate = demand !== null && demand.requests >= policy.minObservedRequests && demand.observedOutcomes === demand.requests &&
    demand.unservedForLack === 0 && demand.shortageSlaBreaches === 0 && available !== null && available > 0;
  const status = confirmed ? 'confirmed_shortage' : rising ? 'early_interest_signal' : adequate ? 'observed_adequate' : 'insufficient_evidence';
  return { status, interestState, growthPercent, rising, demand, availableUniqueProviders: available,
    observedAdequate: adequate, confirmedShortage: confirmed } as const;
}
