import type {Settings} from './defaults.ts';
import {PER_SIDE_FEE_CAP} from './money.ts';

// Proposed internal comparison contract. No approval or tariff authority is implied.
// Values are copied from the canonical effective settings; never set from this module.
export const STRUCTURED_TARIFF_EDITION='traksos-tariff-rules-v1';
export type TariffScalar=number|boolean|string|null;
type Scalar=TariffScalar;
const rules={
  'client.feePct':(s:Settings)=>s.fees.clientFeePct,
  'performer.commissionPct':(s:Settings)=>s.fees.performerCommissionPct,
  'performer.priorityPct':(s:Settings)=>s.fees.priorityCommissionPct,
  'performer.freeUntil':(s:Settings)=>s.fees.freeUntil,
  'fee.perSideCapKopecks':()=>PER_SIDE_FEE_CAP,
  'service.commissionPct':(s:Settings)=>s.fees.serviceCommissionPct,
  'service.capKopecks':(s:Settings)=>Math.min(s.fees.serviceCommissionMax,PER_SIDE_FEE_CAP),
  'service.referralDiscountPct':(s:Settings)=>s.fees.serviceReferralDiscountPct,
  'referral.clientSharePct':(s:Settings)=>s.referral.clientSharePct,
  'referral.days':(s:Settings)=>s.referral.days,
  'referral.welcomeKopecks':(s:Settings)=>s.referral.welcome,
  'referral.performerRewardKopecks':(s:Settings)=>s.referral.performerReward,
  'referral.performerJobs':(s:Settings)=>s.referral.performerJobs,
  'referral.serviceRewardKopecks':(s:Settings)=>s.referral.serviceReward,
  'points.clientSpendCapPct':(s:Settings)=>s.referral.clientSpendCapPct,
  'points.performerSpendCapPct':(s:Settings)=>s.referral.spendCapPct,
  'points.ttlDays':(s:Settings)=>s.referral.ttlDays,
  'pricing.eco.callOutKopecks':(s:Settings)=>s.pricing.tiers?.eco?.callOut,
  'pricing.eco.hourKopecks':(s:Settings)=>s.pricing.tiers?.eco?.hour,
  'pricing.comfort.callOutKopecks':(s:Settings)=>s.pricing.tiers?.comfort?.callOut,
  'pricing.comfort.hourKopecks':(s:Settings)=>s.pricing.tiers?.comfort?.hour,
  'pricing.pro.callOutKopecks':(s:Settings)=>s.pricing.tiers?.pro?.callOut,
  'pricing.pro.hourKopecks':(s:Settings)=>s.pricing.tiers?.pro?.hour,
  'pricing.kmRateKopecks':(s:Settings)=>s.pricing.kmRate,
  'pricing.towBaseKopecks':(s:Settings)=>s.pricing.towBase,
  'pricing.towKmRateKopecks':(s:Settings)=>s.pricing.towKmRate,
  'pricing.roadFactor':(s:Settings)=>s.pricing.roadFactor,
  'pricing.nightFactor':(s:Settings)=>s.pricing.nightK,
  'pricing.nightFromHour':(s:Settings)=>s.pricing.nightFromHour,
  'pricing.nightToHour':(s:Settings)=>s.pricing.nightToHour,
  'pricing.billingStepMinutes':(s:Settings)=>s.pricing.billingStepMinutes,
  'pricing.roundToKopecks':(s:Settings)=>s.pricing.roundTo,
  'pricing.groupShare':(s:Settings)=>s.pricing.groupShare,
  'pricing.groupMinKm':(s:Settings)=>s.pricing.groupMinKm,
  'pricing.consult.priceKopecks':(s:Settings)=>s.pricing.consult?.price,
  'pricing.consult.backDiscountKopecks':(s:Settings)=>s.pricing.consult?.backDiscount,
  'pricing.consult.backHours':(s:Settings)=>s.pricing.consult?.backHours,
  'pricing.consult.autoCloseHours':(s:Settings)=>s.pricing.consult?.autoCloseHours,
  'pricing.corridor.callOutMinKopecks':(s:Settings)=>s.pricing.corridor?.callOutMin,
  'pricing.corridor.callOutMaxKopecks':(s:Settings)=>s.pricing.corridor?.callOutMax,
  'pricing.corridor.hourMinKopecks':(s:Settings)=>s.pricing.corridor?.hourMin,
  'pricing.corridor.hourMaxKopecks':(s:Settings)=>s.pricing.corridor?.hourMax,
  'amount.reconfirmAbovePct':(s:Settings)=>s.amount.reconfirmAbovePct,
  'cancel.searching':(s:Settings)=>s.cancel.scale?.searching,
  'cancel.accepted':(s:Settings)=>s.cancel.scale?.accepted,
  'cancel.enRouteFirstHalf':(s:Settings)=>s.cancel.scale?.en_route_first_half,
  'cancel.enRouteSecondHalf':(s:Settings)=>s.cancel.scale?.en_route_second_half,
  'cancel.arrived':(s:Settings)=>s.cancel.scale?.arrived,
  'cancel.performerFault':(s:Settings)=>s.cancel.scale?.performer_fault,
} satisfies Record<string,(s:Settings)=>Scalar|undefined>;
export type TariffRuleId=keyof typeof rules;
const ids=Object.keys(rules) as TariffRuleId[];
export const isTariffRuleId=(id:string):id is TariffRuleId=>Object.hasOwn(rules,id);
export function validTariffRule(id:TariffRuleId,v:unknown):v is Scalar {
  if(id==='performer.freeUntil'){
    if(v===null)return true;
    if(typeof v!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(v))return false;
    const time=new Date(v+'T00:00:00Z');
    return Number.isFinite(time.getTime())&&time.toISOString().slice(0,10)===v;
  }
  if(typeof v!=='number'||!Number.isFinite(v)||v<0)return false;
  if(id.endsWith('Kopecks'))return Number.isSafeInteger(v);
  if(id.endsWith('Pct'))return v<=100;
  if(id.endsWith('Hour'))return Number.isInteger(v)&&v<=23;
  if(id.startsWith('cancel.')||id==='pricing.groupShare')return v<=1;
  return true;
}
export function projectTariffRules(s:Settings):Partial<Record<TariffRuleId,Scalar>> {
  const values:Partial<Record<TariffRuleId,Scalar>>={};
  for(const id of ids){
    let value:unknown;
    try{value=rules[id](s);}catch{continue;}
    if(validTariffRule(id,value))values[id]=value;
  }
  return values;
}
export interface ApprovedTariffCandidate {
  schema:typeof STRUCTURED_TARIFF_EDITION;
  // Must come from a trusted approval source, NOT from arbitrary request JSON.
  approvalRef:string;
  effectiveAt:string;
  values:Partial<Record<TariffRuleId,Scalar>>;
}
export function compareTariffCandidate(s:Settings,candidate:ApprovedTariffCandidate|null,at:Date){
  const current=projectTariffRules(s);
  const instant=at.getTime();
  const effective=candidate?Date.parse(candidate.effectiveAt):NaN;
  const usable=!!candidate&&candidate.schema===STRUCTURED_TARIFF_EDITION&&
    typeof candidate.approvalRef==='string'&&candidate.approvalRef.trim().length>0&&
    Number.isFinite(instant)&&Number.isFinite(effective)&&effective<=instant&&
    !!candidate.values&&typeof candidate.values==='object'&&!Array.isArray(candidate.values);
  const rows=ids.map(id=>{
    const now=current[id];
    const expected=usable&&Object.hasOwn(candidate!.values,id)?candidate!.values[id]:undefined;
    const status=!validTariffRule(id,now)?'current_unknown':!validTariffRule(id,expected)?'reference_unknown':now===expected?'matching':'different';
    return {id,status};
  });
  return {rows,referenceAvailable:usable,
    status:rows.some(r=>r.status==='different')?'different':rows.some(r=>r.status!=='matching')?'incomplete':'matching_selected_rules',
    // Tax rules, zone prices, individual and per-order promotions, external contracts,
    // historical facts and legal approval verification remain outside this comparison.
    coverage:'selected_rules_only' as const};
}
