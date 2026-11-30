import type {Db} from '../db/index.ts';
import {forbidden,bad} from '../http/router.ts';
import {readRegionalOrderCohort} from './regionalOrderCohort.ts';
import {summarizeFixedSupply,type FixedSupplyScope} from './regionalPointSupplyHistory.ts';

type ReviewPolicy={minRecordedAbsences:number;minObservedBuckets:number;minZeroNearbyBuckets:number};
type Environment='production'|'sandbox'|'unknown';
type Cohort=Awaited<ReturnType<typeof readRegionalOrderCohort>>;
type History=Awaited<ReturnType<typeof summarizeFixedSupply>>;

export function buildRegionalReviewFlags(day:Cohort,night:Cohort,history:History,policy:ReviewPolicy){
  if(![policy.minRecordedAbsences,policy.minObservedBuckets,policy.minZeroNearbyBuckets].every(n=>Number.isSafeInteger(n)&&n>0)
    ||policy.minZeroNearbyBuckets>policy.minObservedBuckets)throw bad('invalid_review_policy','Проверьте пороги анализа');
  const orderFlags=(c:Cohort)=>{
    if(!c.counts)return {state:'unavailable' as const,recordedAbsences:null};
    // The recorded explanation is evidence for human review only, not proof
    // that all workers in the region are absent or that a service SLA failed.
    const recorded=c.counts.absence.not_connected+c.counts.absence.temporarily_unavailable;
    return {state:recorded>=policy.minRecordedAbsences?'review_recorded_absences' as const:'below_review_threshold' as const,
      recordedAbsences:recorded};
  };
  const supplyState=!history||history.observedBuckets<policy.minObservedBuckets?'insufficient_samples':
    history.zeroNearbyBuckets>=policy.minZeroNearbyBuckets?'review_zero_point_samples':'below_review_threshold';
  return {day:orderFlags(day),night:orderFlags(night),pointHistory:{state:supplyState,
    incomplete:!history||history.missingBuckets>0||history.unavailableBuckets>0},
    regionalAdequacy:'not_assessed' as const,regionalShortage:'not_confirmed' as const};
}

// Internal read only. Caller supplies a trusted configured point/policy, never
// a guest location or an arbitrary customer order. No notifications or writes.
export async function readRegionalDemandAdminReport(db:Db,actorId:string,scope:FixedSupplyScope,from:Date,until:Date,
  policy:ReviewPolicy,environment:Environment){
  if(environment!=='production')throw forbidden();
  return db.tx(async q=>{
    await q.query('set transaction isolation level repeatable read, read only');
    const admin=await q.one<{ok:boolean}>(`select exists(select 1 from users
      where id=$1 and status='active' and deleted_at is null and 'admin'=any(roles) and admin_preview_until is null) as ok`,[actorId]);
    if(!admin?.ok)throw forbidden();
    const clock=await q.one<{as_of:Date}>('select transaction_timestamp() as as_of');
    if(!clock||!Number.isFinite(+new Date(clock.as_of))||!(until instanceof Date)||+until>+new Date(clock.as_of))
      throw bad('invalid_report_period','Период отчёта не должен заканчиваться в будущем');
    const common={region:scope.region,zone:scope.zone,service:scope.point.service,from,until};
    // Demand is split by the stored order shift flag. Supply history is sampled
    // throughout the whole period; it must not be attributed to either shift.
    const day=await readRegionalOrderCohort(q,{...common,night:false},environment);
    const night=await readRegionalOrderCohort(q,{...common,night:true},environment);
    const history=await summarizeFixedSupply(q,scope,from,until,environment);
    return {coverage:'partial' as const,asOf:new Date(clock.as_of).toISOString(),
      region:scope.region,zone:scope.zone,service:scope.point.service,pointId:scope.pointId,
      demand:{day,night},supply:{scope:'fixed_point_all_hours' as const,history},
      review:buildRegionalReviewFlags(day,night,history,policy),
      limitations:['current_state_of_creation_cohorts','point_not_region','no_shift_matched_supply',
        'historical_test_provenance_incomplete','no_guest_interest_or_shortage_sla_evidence']};
  });
}
