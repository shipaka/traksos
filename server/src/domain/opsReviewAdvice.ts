import type {projectOrderCohort} from './opsOrderCohort.ts';
type Cohort=ReturnType<typeof projectOrderCohort>;
export type ReviewPolicy={version:string;minOrders:number;minCases:number;minShareBps:number};
type Kind='partner_review'|'shift_review'|'response_review'|'offer_review'|'evidence_review';
type Recommendation={service:string;zone:string;night:boolean;kind:Kind;cases:number;orders:number;shareBps:number;
  commissionReview:'not_evaluated'};
export function validateOpsAdvicePolicy(p:ReviewPolicy){
  if(!p||typeof p.version!=='string'||!/^[a-zA-Z0-9_-]{1,60}$/.test(p.version)||
    !Number.isSafeInteger(p.minOrders)||p.minOrders<1||p.minOrders>10000||
    !Number.isSafeInteger(p.minCases)||p.minCases<1||p.minCases>10000||
    !Number.isSafeInteger(p.minShareBps)||p.minShareBps<1||p.minShareBps>10000)
    throw Error('Invalid operations review policy');
}
const key=(r:Recommendation)=>JSON.stringify([r.service,r.zone,r.night,r.kind]);
/** A checklist for human review, never a staffing estimator or a campaign
 * quote. Stored current failure reasons do not establish true regional supply.
 * One order contributes to exactly one reason and each action remains scoped
 * to its own service, zone and stored shift. No ranking by staff or profit. */
export function buildOpsReviewAdvice(cohort:Cohort,policy?:ReviewPolicy){
  const flags={regionalShortageConfirmed:false as const,headcount:null,automaticCommission:false as const,
    automaticRecruitment:false as const,commissionScopeSupported:false as const};
  if(!policy)return {...flags,status:'disabled' as const,policy:null,items:[]};
  validateOpsAdvicePolicy(policy);
  if(cohort.status!=='observed')return {...flags,status:'unavailable' as const,policy:{...policy},items:[]};
  const items:Recommendation[]=[];
  let unknownScopeOrders=0,smallSampleGroups=0;
  for(const g of cohort.byZone){
    if(g.zone==='unknown'||g.service==='unknown'){unknownScopeOrders+=g.total;continue;}
    if(g.total<policy.minOrders){smallSampleGroups++;continue;}
    const candidates:[Kind,number][]=[
      ['partner_review',g.absence.not_connected],
      ['shift_review',g.absence.temporarily_unavailable],
      ['response_review',g.absence.no_response],
      ['offer_review',g.absence.offers_withdrawn],
      ['evidence_review',g.absence.unknown],
    ];
    for(const [kind,cases] of candidates){
      // Exact integer cross multiplication; percentage is rounded DOWN for
      // display. Denominator is all retained created orders in this group,
      // not the population of eligible workers or unsuccessful attempts.
      if(cases<policy.minCases||cases*10000<g.total*policy.minShareBps)continue;
      items.push({service:g.service,zone:g.zone,night:g.night,kind,cases,orders:g.total,
        shareBps:Math.floor(cases*10000/g.total),commissionReview:'not_evaluated'});
    }
  }
  items.sort((a,b)=>b.cases-a.cases||b.shareBps-a.shareBps||key(a).localeCompare(key(b)));
  return {...flags,status:'review_only' as const,policy:{...policy},items,unknownScopeOrders,smallSampleGroups,
    coverage:'retained_current_failure_reasons' as const,
    // Existing commission campaigns are service-wide, not geo/shift-bound.
    // No suggestion of a rate, budget, headcount, schedule or payout.
    experimentPrerequisites:['verify_production_history','verify_matching_supply_by_shift',
      'verify_unit_economics','approve_budget_and_scope','verify_campaign_enforcement','define_comparison_and_stop_rule'] as const};
}
