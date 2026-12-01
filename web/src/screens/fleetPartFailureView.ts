const obj=(x:unknown):x is Record<string,unknown>=>!!x&&typeof x==='object'&&!Array.isArray(x);
const exact=(x:Record<string,unknown>,keys:string[])=>Object.keys(x).length===keys.length&&keys.every(k=>Object.prototype.hasOwnProperty.call(x,k));
const id=(x:unknown):x is string=>typeof x==='string'&&x.length>0&&x.length<=160&&x===x.trim()&&!/[\x00-\x1f\x7f]/.test(x);
const day=(x:unknown):x is string=>typeof x==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(x)&&
  Number.isFinite(Date.parse(x+'T00:00:00Z'))&&new Date(x+'T00:00:00Z').toISOString().slice(0,10)===x;
const count=(x:unknown):x is number=>typeof x==='number'&&Number.isSafeInteger(x)&&x>=0&&x<=100000;
export type FailurePolicy={part:{manufacturerId:string;articleId:string;variantId:string};metric:'days'|'km';
  threshold:number;installedFrom:string;installedBefore:string;asOf:string};
export type FailureChoice={id:string;policy:FailurePolicy};
const policyKeys=['part','metric','threshold','installedFrom','installedBefore','asOf'];
function policy(x:unknown):FailurePolicy|null{
  if(!obj(x)||!exact(x,policyKeys)||!obj(x.part)||!exact(x.part,['manufacturerId','articleId','variantId'])||
    !id(x.part.manufacturerId)||!id(x.part.articleId)||!id(x.part.variantId)||(x.metric!=='days'&&x.metric!=='km')||
    typeof x.threshold!=='number'||!Number.isSafeInteger(x.threshold)||x.threshold<=0||
    !day(x.installedFrom)||!day(x.installedBefore)||!day(x.asOf)||x.installedFrom>=x.installedBefore||
    Date.parse(x.installedBefore)>Date.parse(x.asOf)+86400000)return null;
  return {part:{manufacturerId:x.part.manufacturerId,articleId:x.part.articleId,variantId:x.part.variantId},
    metric:x.metric,threshold:x.threshold,installedFrom:x.installedFrom,installedBefore:x.installedBefore,asOf:x.asOf};
}
const policyKey=(p:FailurePolicy)=>JSON.stringify([p.part.manufacturerId,p.part.articleId,p.part.variantId,p.metric,p.threshold,p.installedFrom,p.installedBefore,p.asOf]);
export function decodeFailureChoices(raw:unknown,scopeId:string):FailureChoice[]|null{
  if(!obj(raw)||!exact(raw,['scopeId','reports'])||raw.scopeId!==scopeId||!Array.isArray(raw.reports)||raw.reports.length>500)return null;
  const seen=new Set<string>(),out:FailureChoice[]=[];
  for(const item of raw.reports){
    if(!obj(item)||!exact(item,['id','policy'])||!id(item.id)||seen.has(item.id))return null;
    const p=policy(item.policy);if(!p)return null;
    seen.add(item.id);out.push({id:item.id,policy:p});
  }
  return out;
}
const causeKeys=['manufacturing','installation','operation','external','other','unknown'] as const;
type Cause=typeof causeKeys[number];
type Counts={confirmedInstallations:number;earlyFailure:number;reachedThreshold:number;pendingFollowup:number;unknownOutcome:number;excludedUnconfirmed:number};
export type FailureView={status:'partial'|'unavailable'|'insufficient_sample';report:null}|
  {status:'available';report:Counts&{earlyFailureCauses:Record<Cause,number>|null;observedBounds:{minimumNumerator:number;maximumNumerator:number;denominator:number}}};
const countKeys=['confirmedInstallations','earlyFailure','reachedThreshold','pendingFollowup','unknownOutcome','excludedUnconfirmed'] as const;
export function decodeFailureResult(raw:unknown,scopeId:string,choice:FailureChoice):FailureView|null{
  if(!obj(raw)||!exact(raw,['scopeId','reportId','status','report'])||raw.scopeId!==scopeId||raw.reportId!==choice.id)return null;
  if(raw.status==='partial'||raw.status==='unavailable'||raw.status==='insufficient_sample')
    return raw.report===null?{status:raw.status,report:null}:null;
  if(raw.status!=='available'||!obj(raw.report)||!exact(raw.report,[...policyKeys,...countKeys,'earlyFailureCauses','observedBounds']))return null;
  const r=raw.report;
  const p=policy(Object.fromEntries(policyKeys.map(k=>[k,r[k]])));
  if(!p||policyKey(p)!==policyKey(choice.policy))return null;
  if(!countKeys.every(k=>count(r[k])))return null;
  const c=Object.fromEntries(countKeys.map(k=>[k,r[k]])) as Counts;
  if(c.confirmedInstallations<2||c.confirmedInstallations+c.excludedUnconfirmed>100000||
    c.earlyFailure+c.reachedThreshold+c.pendingFollowup+c.unknownOutcome!==c.confirmedInstallations)return null;
  const b=r.observedBounds;
  if(!obj(b)||!exact(b,['minimumNumerator','maximumNumerator','denominator'])||
    b.minimumNumerator!==c.earlyFailure||b.maximumNumerator!==c.earlyFailure+c.pendingFollowup+c.unknownOutcome||
    b.denominator!==c.confirmedInstallations)return null;
  let causes:Record<Cause,number>|null=null;
  if(r.earlyFailureCauses!==null){
    const value=r.earlyFailureCauses;
    if(!obj(value)||!exact(value,[...causeKeys])||!causeKeys.every(k=>count(value[k])))return null;
    causes=Object.fromEntries(causeKeys.map(k=>[k,value[k]])) as Record<Cause,number>;
    if(Object.values(causes).reduce((a,b)=>a+b,0)!==c.earlyFailure)return null;
  }
  return {status:'available',report:{...c,earlyFailureCauses:causes,observedBounds:{
    minimumNumerator:c.earlyFailure,maximumNumerator:c.earlyFailure+c.pendingFollowup+c.unknownOutcome,denominator:c.confirmedInstallations}}};
}
export function filterFailureChoices(items:readonly FailureChoice[],query:string){
  const q=query.trim().toLocaleLowerCase('ru-RU');
  return items.filter(x=>[x.policy.part.manufacturerId,x.policy.part.articleId,x.policy.part.variantId].some(s=>s.toLocaleLowerCase('ru-RU').includes(q)));
}
