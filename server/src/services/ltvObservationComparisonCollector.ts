import {assembleLtvPaymentObservation,LTV_OBSERVATION_LIMITS,type LtvPaymentObservation} from "./ltvPaymentObservation.ts";
import {ltvObservationReviewCommitment,type LtvObservationReviewSource} from "./ltvObservationReviewSource.ts";
import {compareLtvObservationInventory,type LtvObservationInventoryComparison} from "./ltvObservationInventoryBridge.ts";
import type {LtvInventory} from "./ltvInventoryReconciliation.ts";
import {LTV_PUBLISHED_MEMBER_LIMIT,LTV_PUBLISHED_ENTRY_LIMIT} from "./ltvReleasePreparation.ts";
import type {LtvCohortScope} from "./ltvCohortSnapshot.ts";

const scopeKeys=["scopeId","releaseId","methodologyRevision","currency","cohortStart","cohortEnd","observedThrough"] as const;
export interface LtvComparisonPin {
  scope:LtvCohortScope;observationDigest:string;generation:string;validUntilMs:number;
  reviewRevision:string;reviewDigest:string;reviewCount:number;
  inventoryRevision:string;inventoryDigest:string;memberCount:number;revenueCount:number;costCount:number;
}
export interface LtvComparisonAuthority {
  /** Independent, coherent, non-reusable generation. Never derive from input rows. */
  current(scope:Readonly<LtvCohortScope>,digest:string):Promise<LtvComparisonPin|null>;
}
export interface LtvComparisonInventorySource {
  /** Enforce each limit at source, returning no silently truncated inventory. */
  read(scope:Readonly<LtvCohortScope>,revision:string,limits:Readonly<{members:number;revenue:number;costs:number}>):Promise<LtvInventory>;
}
export type LtvComparisonCollection={status:"compared";comparison:LtvObservationInventoryComparison}|
  {status:"unavailable";reason:"invalid_observation"|"approval_missing"|"approval_changed"|"source_mismatch"|"source_unavailable"};
const hash=(v:unknown)=>typeof v==="string"&&/^[0-9a-f]{64}$/.test(v);
const key=(v:unknown)=>typeof v==="string"&&/^[A-Za-z0-9_.:-]{1,128}$/.test(v);
const count=(v:number,max:number)=>Number.isSafeInteger(v)&&v>=0&&v<=max;
function identity(p:LtvComparisonPin|null,scope:LtvCohortScope,digest:string,now:number):string|null{
  if(!p||!p.scope||!scopeKeys.every(k=>p.scope[k]===scope[k])||p.observationDigest!==digest||
    !key(p.generation)||!key(p.reviewRevision)||!key(p.inventoryRevision)||
    !hash(p.reviewDigest)||!hash(p.inventoryDigest)||!Number.isSafeInteger(now)||now<0||
    !Number.isSafeInteger(p.validUntilMs)||p.validUntilMs<=now||
    !count(p.reviewCount,LTV_OBSERVATION_LIMITS.orders)||!count(p.memberCount,LTV_PUBLISHED_MEMBER_LIMIT)||
    !count(p.revenueCount,LTV_PUBLISHED_ENTRY_LIMIT)||!count(p.costCount,LTV_PUBLISHED_ENTRY_LIMIT)||
    p.revenueCount+p.costCount>LTV_PUBLISHED_ENTRY_LIMIT)return null;
  return JSON.stringify([scopeKeys.map(k=>p.scope[k]),p.observationDigest,p.generation,p.validUntilMs,
    p.reviewRevision,p.reviewDigest,p.reviewCount,p.inventoryRevision,p.inventoryDigest,p.memberCount,p.revenueCount,p.costCount]);
}
/** Internal comparison only. An authority provider must enforce live access
 * and irreversible generation changes. No publication or financial mutation. */
export async function collectLtvObservationComparison(observation:LtvPaymentObservation,expectedDigest:string,
  authority:LtvComparisonAuthority,reviews:LtvObservationReviewSource,inventory:LtvComparisonInventorySource,
  now:()=>number=Date.now):Promise<LtvComparisonCollection>{
  let checked:LtvPaymentObservation;
  try{
    if(!hash(expectedDigest)||observation.digest!==expectedDigest||observation.coverage!=="partial"||
      observation.status!=="observed_current_state")throw Error("invalid observation");
    checked=assembleLtvPaymentObservation({scope:observation.scope,members:observation.members},
      observation.todayMsk,observation.orders,observation.payments,observation.postings);
    if(checked.digest!==expectedDigest)throw Error("invalid digest");
  }catch{return {status:"unavailable",reason:"invalid_observation"};}
  const scope=Object.freeze({...checked.scope});
  let lastTime=-1;
  function clock(){
    const t=now();
    if(!Number.isSafeInteger(t)||t<0||t<lastTime)throw Error("invalid clock");
    lastTime=t;return t;
  }
  let phase:"authority"|"source"|"validation"="authority";
  try{
    const initial=await authority.current(scope,expectedDigest),firstTime=clock();
    const pin=initial===null?null:structuredClone(initial);
    const fixed=identity(pin,scope,expectedDigest,firstTime);
    if(!pin||!fixed)return {status:"unavailable",reason:"approval_missing"};
    const stillCurrent=async()=>identity(await authority.current(scope,expectedDigest),scope,expectedDigest,clock())===fixed;
    if(pin.memberCount!==checked.members.length||pin.reviewCount>checked.groups.filter(g=>g.invoice!==null).length)
      return {status:"unavailable",reason:"source_mismatch"};
    phase="source";
    const raw=await reviews.read(scope,pin.reviewRevision,expectedDigest,pin.reviewCount+1);
    phase="validation";
    if(!Array.isArray(raw)||raw.length!==pin.reviewCount)return {status:"unavailable",reason:"source_mismatch"};
    const rows=structuredClone(raw);
    if(ltvObservationReviewCommitment(checked,expectedDigest,pin.reviewRevision,rows)!==pin.reviewDigest)
      return {status:"unavailable",reason:"source_mismatch"};
    phase="authority";
    if(!await stillCurrent())return {status:"unavailable",reason:"approval_changed"};
    phase="source";
    const input=await inventory.read(scope,pin.inventoryRevision,Object.freeze({
      members:pin.memberCount+1,revenue:pin.revenueCount+1,costs:pin.costCount+1}));
    phase="validation";
    if(!input||input.revision!==pin.inventoryRevision||!Array.isArray(input.members)||!Array.isArray(input.revenue)||
      !Array.isArray(input.costs)||input.members.length!==pin.memberCount||input.revenue.length!==pin.revenueCount||
      input.costs.length!==pin.costCount)return {status:"unavailable",reason:"source_mismatch"};
    const comparison=compareLtvObservationInventory(checked,rows,structuredClone(input),pin);
    phase="authority";
    if(!await stillCurrent())return {status:"unavailable",reason:"approval_changed"};
    return {status:"compared",comparison};
  }catch{return {status:"unavailable",reason:phase==="validation"?"source_mismatch":"source_unavailable"};}
}
