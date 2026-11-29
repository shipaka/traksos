import type { ReliabilityResult } from './performerReliability.ts';

// Preview only, after existing eligibility filters and ranking, before truncation.
// This is neither authorization nor a public rating.
export type PriorityPreview =
  | { status: 'disabled' | 'preview'; orderedIds: string[]; demotedIds: string[] }
  | { status: 'blocked'; reason: 'invalid_candidates' | 'incomplete_evidence' | 'manual_safety_review'; candidateIds: string[] };

export function previewPerformerPriority(
  orderedEligibleIds: readonly string[],
  assessments: ReadonlyMap<string, ReliabilityResult>,
  enabled: boolean,
): PriorityPreview {
  if (enabled !== true)
    return {status:'disabled',orderedIds:[...orderedEligibleIds],demotedIds:[]};
  const seen = new Set<string>();
  for (const id of orderedEligibleIds) {
    if (typeof id !== 'string' || !id || id !== id.trim() || seen.has(id))
      return {status:'blocked',reason:'invalid_candidates',candidateIds:[]};
    seen.add(id);
  }
  const safety: string[] = [], unknown: string[] = [], normal: string[] = [], demoted: string[] = [];
  for (const id of orderedEligibleIds) {
    switch (assessments.get(id)?.status) {
      case 'manual_safety_review': safety.push(id); break;
      case 'demotion_candidate': demoted.push(id); break;
      case 'normal':
      case 'insufficient_sample': normal.push(id); break;
      default: unknown.push(id);
    }
  }
  // A blocked preview has no recommendation list and cannot establish clearance,
  // removal or an automatic sanction.
  if (safety.length) return {status:'blocked',reason:'manual_safety_review',candidateIds:safety};
  if (unknown.length) return {status:'blocked',reason:'incomplete_evidence',candidateIds:unknown};
  return {status:'preview',orderedIds:[...normal,...demoted],demotedIds:demoted};
}
