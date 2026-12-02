import {createHash} from 'node:crypto';
import {z} from 'zod';
import {reviewRegionalAdvertising} from '../domain/regionalAdvertisingReview.ts';

const id=z.string().regex(/^[a-z0-9][a-z0-9:_-]{0,63}$/);
const instant=z.string().refine(v=>{
  const n=Date.parse(v);return Number.isFinite(n)&&new Date(n).toISOString()===v;
});
const count=z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER);
const positive=count.min(1);
const scope=z.object({regionId:id,service:id,from:instant,to:instant}).strict();
const policy=z.object({minOrders:positive,minFailed:positive,minSlots:positive,minSpendKopecks:positive,
  minFailureBps:positive.max(10000),minUncoveredBps:positive.max(10000)}).strict();
const releaseSchema=z.object({
  releaseId:id,methodologyId:id,policyId:id,scope,policy,asOf:instant,expiresAt:instant,
  frozen:z.literal(true),currency:z.literal('RUB'),
  sourceRevisions:z.object({spend:id,demand:id,supply:id,disclosure:id}).strict(),
  spend:z.object({confirmedKopecks:count,unattributedKopecks:count}).strict(),
  demand:z.object({orders:count,failedNoProvider:count,attributedConversions:count,unknownAttribution:count}).strict(),
  availability:z.object({observedSlots:count,slotsWithoutEligibleProvider:count}).strict(),
  // Independently measured distinct eligible subjects, NOT event/slot counts.
  cells:z.object({spendSubjects:count,demandSubjects:count,failedSubjects:count,
    nonFailedSubjects:count,convertedSubjects:count,nonConvertedSubjects:count,supplySubjects:count}).strict(),
  minimumCell:count.min(5),
}).strict();
type Release=z.infer<typeof releaseSchema>;
export type RegionalAdvisory={methodology:'regional-advertising-review-v1';releaseId:string;
  scope:Release['scope'];expiresAt:string;recommendation:'review_spend_and_coverage'|'no_joint_signal'};
export type RegionalAdvisoryRead={status:'denied'|'limited'|'unavailable'}|{status:'ok';report:RegionalAdvisory};
export interface RegionalAdvisoryProvider {
  // Durable shared actor/global budget; reserve before reading any artifact.
  reserveRead(actorId:string):Promise<boolean>;
  // One fixed independently approved immutable artifact; no live query or filters.
  readPublished():Promise<unknown|null>;
  // Independent authority must bind exact private artifact digest AND output,
  // enforce release allowlist, expiry and cross-report differencing restrictions.
  authorizeDisclosure(input:{releaseId:string;artifactDigest:string;outputDigest:string}):Promise<boolean>;
}
const digest=(v:unknown)=>createHash('sha256').update(JSON.stringify(v)).digest('hex');
function project(raw:unknown,now:Date){
  const parsed=releaseSchema.safeParse(raw);
  if(!parsed.success)return null;
  const r=parsed.data,s=r.scope,t=+now,from=Date.parse(s.from),to=Date.parse(s.to),
    asOf=Date.parse(r.asOf),expiry=Date.parse(r.expiresAt);
  if(!Number.isFinite(t)||from>=to||to-from>30*86400000||to>asOf||asOf>t||expiry<=t||
    expiry-asOf>30*86400000||s.regionId==='unknown'||s.service==='unknown')return null;
  const c=r.cells,d=r.demand,a=r.availability;
  if(Object.values(c).some(n=>n<r.minimumCell)||c.demandSubjects>d.orders||
    c.failedSubjects>d.failedNoProvider||c.nonFailedSubjects>d.orders-d.failedNoProvider||
    c.convertedSubjects>d.attributedConversions||c.nonConvertedSubjects>d.orders-d.attributedConversions||
    c.failedSubjects>c.demandSubjects||c.nonFailedSubjects>c.demandSubjects||
    c.convertedSubjects>c.demandSubjects||c.nonConvertedSubjects>c.demandSubjects||
    a.slotsWithoutEligibleProvider<r.minimumCell||a.observedSlots-a.slotsWithoutEligibleProvider<r.minimumCell)
    return null;
  const result=reviewRegionalAdvertising(s,r.policy,{scope:s,complete:true,value:r.spend},
    {scope:s,complete:true,value:d},{scope:s,complete:true,value:a});
  if(result.status==='insufficient_evidence')return null;
  const report:RegionalAdvisory={methodology:'regional-advertising-review-v1',releaseId:r.releaseId,
    scope:{...s},expiresAt:r.expiresAt,recommendation:result.status};
  return {report,artifactDigest:digest(r),outputDigest:digest(report)};
}

/** No exact fallback. A coarse label is still a disclosure; independent approval
 * and live session/permission checks are mandatory, not a privacy guarantee. */
export async function readRegionalAdvisory(provider:RegionalAdvisoryProvider,actorId:string,
  liveAuthorized:()=>Promise<boolean>,now:()=>Date=()=>new Date()):Promise<RegionalAdvisoryRead>{
  if(!actorId||await liveAuthorized()!==true)return {status:'denied'};
  if(await provider.reserveRead(actorId)!==true)return {status:'limited'};
  const raw=await provider.readPublished();
  if(await liveAuthorized()!==true)return {status:'denied'};
  const p=project(raw,now());
  if(!p)return {status:'unavailable'};
  if(await provider.authorizeDisclosure({releaseId:p.report.releaseId,artifactDigest:p.artifactDigest,
    outputDigest:p.outputDigest})!==true)return {status:'unavailable'};
  if(await liveAuthorized()!==true)return {status:'denied'};
  if(!Number.isFinite(+now())||Date.parse(p.report.expiresAt)<=+now())return {status:'unavailable'};
  return {status:'ok',report:p.report};
}
