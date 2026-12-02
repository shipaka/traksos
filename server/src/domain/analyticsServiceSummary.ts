import {classifyIntent, type IntentEvidence, type IntentStage} from './analyticsIntent.ts';

/** Internal, already normalized service-specific chains within one report period.
 * The collector must join trusted milestones, remove test/bot/opt-out traffic,
 * and consolidate repeated events before calling this function.
 * IDs are opaque period-scoped keys; never expose them in the report.
 */
export interface ServiceChain {
  chainId: string;
  sessionId: string;
  serviceId: string;
  evidence: IntentEvidence;
}

const emptyStages = (): Record<IntentStage, number> => ({
  view:0, interest:0, search:0, probable_request:0, submitted:0, assigned:0, completed:0,
});
function emptySummary(serviceId:string) {
  return {
    serviceId, observedChains:0, uniqueSessions:0,
    stages:emptyStages(), timing:{urgent:0,scheduled:0,unknown:0},
    confirmedDemandChains:0, cancelledChains:0, zeroResultChains:0,
    inactiveAfterSearchChains:0, verifiedUnservedAttemptChains:0,
    unservedCauses:{no_registered:0,no_qualified:0,outside_area:0,offline:0,busy:0,no_response:0},
    zeroResultCauses:{no_registered:0,no_qualified:0,outside_area:0,offline:0,busy:0,no_response:0,filter_mismatch:0,network_error:0,api_error:0,unknown:0},
  };
}
type Summary = ReturnType<typeof emptySummary>;

/** No cross-service sum of sessions. Stage counts are exclusive per chain.
 * Zero-result and unserved counters are chain counts, NOT event/attempt totals.
 * No missing measurements are synthesized as zero-valued service rows.
 * Internal aggregate only: apply small-cell disclosure policy before export.
 */
export function summarizeServiceChains(chains:readonly ServiceChain[]):Summary[] {
  const seen=new Set<string>();
  const groups=new Map<string,{summary:Summary;sessions:Set<string>}>();
  for(const chain of chains){
    if(!chain.chainId || !chain.sessionId || !chain.serviceId)
      throw new Error('Missing normalized analytics chain key');
    if(seen.has(chain.chainId))
      throw new Error('Duplicate normalized analytics chain');
    seen.add(chain.chainId);
    const result=classifyIntent(chain.evidence);
    if(!result.hasObservedActivity) continue;
    let group=groups.get(chain.serviceId);
    if(!group){
      group={summary:emptySummary(chain.serviceId),sessions:new Set<string>()};
      groups.set(chain.serviceId,group);
    }
    group.sessions.add(chain.sessionId);
    const row=group.summary;
    row.observedChains++;
    row.stages[result.stage]++;
    row.timing[result.timing]++;
    if(result.confirmedDemand) row.confirmedDemandChains++;
    if(result.cancelled) row.cancelledChains++;
    if(result.zeroResults){
      row.zeroResultChains++;
      const cause=result.zeroResultCause;
      if(cause) row.zeroResultCauses[cause]++;
    }
    if(result.inactiveAfterSearch) row.inactiveAfterSearchChains++;
    if(result.verifiedUnservedAttempt){
      row.verifiedUnservedAttemptChains++;
      const cause=result.attemptCause;
      if(cause && Object.hasOwn(row.unservedCauses,cause))
        row.unservedCauses[cause as keyof typeof row.unservedCauses]++;
    }
  }
  return [...groups.values()].map(({summary,sessions})=>({
    ...summary,uniqueSessions:sessions.size,
  })).sort((a,b)=>a.serviceId.localeCompare(b.serviceId));
}
