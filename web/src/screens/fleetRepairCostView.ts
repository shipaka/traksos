// P12-08: decode only the aggregate matching the current server-approved scope.
export const repairModes=['internal','external'] as const;
export const repairCostKinds=['labor','materials','downtime','other'] as const;
type Mode=typeof repairModes[number];
type Kind=typeof repairCostKinds[number];
type Coverage='complete'|'partial'|'unavailable';
type Amount=string|null;
type Mean={numerator:string;denominator:number};
type Delta={numerator:string;denominator:string};
type Component={kind:Kind;observedKopecks:Amount;totalKopecks:Amount;completeCount:number;partialCount:number;unavailableCount:number};
type Summary={mode:Mode;cohortCoverage:Coverage;completedRepairs:number;fullyCostedRepairs:number;components:Component[];totalKopecks:Amount;averageKopecks:Mean|null};
export type RepairCostOption={cohortKey:string;label:string;workScopeId:string;vehicleClassId:string;minimumSample:number};
export type RepairCostRequest={cohortKey:string;fromMs:number;toMs:number};
export type RepairCostView={asOfMs:number;summaries:[Summary,Summary];difference:Delta|null;
  comparisonStatus:'comparable'|'incomplete_evidence'|'insufficient_sample'};
const obj=(x:unknown):x is Record<string,unknown>=>!!x&&typeof x==='object'&&!Array.isArray(x);
const key=(x:unknown):x is string=>typeof x==='string'&&x.length>0&&x.length<=160&&x===x.trim();
const count=(x:unknown):x is number=>typeof x==='number'&&Number.isInteger(x)&&x>=0&&x<=5000;
const ms=(x:unknown):x is number=>typeof x==='number'&&Number.isSafeInteger(x)&&x>=0&&x<=8640000000000000;
const coverage=(x:unknown):x is Coverage=>x==='complete'||x==='partial'||x==='unavailable';
const amount=(x:unknown):x is Amount=>x===null||(typeof x==='string'&&/^(0|[1-9][0-9]{0,39})$/.test(x));
const signed=(x:unknown):x is string=>typeof x==='string'&&/^(0|-?[1-9][0-9]{0,44})$/.test(x);
export function validRepairCostOptions(options:readonly RepairCostOption[]){
  return options.length>0&&options.length<=100&&new Set(options.map(o=>o.cohortKey)).size===options.length&&
    options.every(o=>key(o.cohortKey)&&key(o.label)&&key(o.workScopeId)&&key(o.vehicleClassId)&&count(o.minimumSample)&&o.minimumSample>0);
}
// Modern Moscow civil dates (UTC+3 from 2015). Inclusive UI end day is
// converted to the exclusive boundary. Never send the device's timezone.
const day=86400000,offset=10800000;
function midnight(value:string){
  if(!/^\d{4}-\d{2}-\d{2}$/.test(value)||value<'2015-01-01'||value>'9999-12-30')return null;
  const t=Date.parse(value+'T00:00:00Z');
  return Number.isFinite(t)&&new Date(t).toISOString().slice(0,10)===value?t-offset:null;
}
export function buildRepairCostRequest(options:readonly RepairCostOption[],cohortKey:string,from:string,through:string,now:number):RepairCostRequest|null{
  if(!validRepairCostOptions(options)||!options.some(o=>o.cohortKey===cohortKey)||!ms(now))return null;
  const a=midnight(from),b=midnight(through);
  if(a===null||b===null||b<a||b+day-a>366*day||b+day>now)return null;
  return {cohortKey,fromMs:a,toMs:b+day};
}
function summary(raw:unknown,mode:Mode):Summary|null{
  if(!obj(raw)||raw.mode!==mode||!coverage(raw.cohortCoverage)||!count(raw.completedRepairs)||
    !count(raw.fullyCostedRepairs)||raw.fullyCostedRepairs>raw.completedRepairs||
    !amount(raw.totalKopecks)||!Array.isArray(raw.components)||raw.components.length!==4)return null;
  const n=raw.completedRepairs,fully=raw.fullyCostedRepairs,cov=raw.cohortCoverage;
  if(cov==='unavailable'&&n!==0)return null;
  const components:Component[]=[];
  for(const [i,kind] of repairCostKinds.entries()){
    const c:unknown=raw.components[i];
    if(!obj(c)||c.kind!==kind||!amount(c.observedKopecks)||!amount(c.totalKopecks)||
      !count(c.completeCount)||!count(c.partialCount)||!count(c.unavailableCount)||
      c.completeCount+c.partialCount+c.unavailableCount!==n||c.completeCount<fully)return null;
    const complete=cov==='complete'&&n>0&&c.completeCount===n;
    if(complete?(c.totalKopecks===null||c.totalKopecks!==c.observedKopecks):c.totalKopecks!==null)return null;
    if((c.completeCount>0&&c.observedKopecks===null)||(n===c.unavailableCount&&c.observedKopecks!==null))return null;
    components.push({kind,observedKopecks:c.observedKopecks,totalKopecks:c.totalKopecks,
      completeCount:c.completeCount,partialCount:c.partialCount,unavailableCount:c.unavailableCount});
  }
  const total=raw.totalKopecks;
  const complete=cov==='complete'&&n>0&&fully===n;
  let average:Mean|null=null;
  if(complete){
    if(total===null||components.some(c=>c.totalKopecks===null)||
      components.reduce((a,c)=>a+BigInt(c.totalKopecks!),0n)!==BigInt(total)||
      !obj(raw.averageKopecks)||raw.averageKopecks.numerator!==total||raw.averageKopecks.denominator!==n)return null;
    average={numerator:total,denominator:n};
  }else if(total!==null||raw.averageKopecks!==null)return null;
  return {mode,cohortCoverage:cov,completedRepairs:n,fullyCostedRepairs:fully,components,totalKopecks:total,averageKopecks:average};
}
export function decodeRepairCostView(raw:unknown,ownerId:string,option:RepairCostOption,r:RepairCostRequest):RepairCostView|null{
  if(!obj(raw)||raw.cohortKey!==r.cohortKey||option.cohortKey!==r.cohortKey||!obj(raw.report))return null;
  const x=raw.report;
  if(x.organizationId!==ownerId||x.workScopeId!==option.workScopeId||x.vehicleClassId!==option.vehicleClassId||
    x.minimumSample!==option.minimumSample||x.currency!=='RUB'||x.causalSavingsAssessed!==false||x.commissionsChanged!==false||
    x.differenceBasis!=='external_minus_internal_mean'||!obj(x.period)||x.period.fromMs!==r.fromMs||x.period.toMs!==r.toMs||
    !ms(x.asOfMs)||x.asOfMs<r.toMs||!Array.isArray(x.summaries)||x.summaries.length!==2)return null;
  const a=summary(x.summaries[0],'internal'),b=summary(x.summaries[1],'external');
  if(!a||!b)return null;
  const summaries:[Summary,Summary]=[a,b];
  const comparable=summaries.every(s=>s.totalKopecks!==null&&s.completedRepairs>=option.minimumSample);
  const comparisonStatus=comparable?'comparable':summaries.some(s=>s.cohortCoverage!=='complete'||
    s.completedRepairs!==s.fullyCostedRepairs)?'incomplete_evidence':'insufficient_sample';
  if(x.comparisonStatus!==comparisonStatus)return null;
  let difference:Delta|null=null;
  if(comparable){
    const d=x.difference;
    const numerator=(BigInt(b.totalKopecks!)*BigInt(a.completedRepairs)-BigInt(a.totalKopecks!)*BigInt(b.completedRepairs)).toString();
    const denominator=(BigInt(a.completedRepairs)*BigInt(b.completedRepairs)).toString();
    if(!obj(d)||!signed(d.numerator)||d.numerator!==numerator||d.denominator!==denominator)return null;
    difference={numerator,denominator};
  }else if(x.difference!==null)return null;
  return {asOfMs:x.asOfMs,summaries,difference,comparisonStatus};
}
export function formatRepairKopecks(value:Amount){
  if(value===null)return 'Нет подтверждённой суммы';
  const n=BigInt(value),abs=n<0n?-n:n;
  return (n<0n?'−':'')+(abs/100n).toString().replace(/\B(?=(\d{3})+(?!\d))/g,'\u00a0')+','+
    (abs%100n).toString().padStart(2,'0')+' ₽';
}
export function formatRepairMean(value:Mean|Delta|null){
  if(!value)return 'Не рассчитано';
  const n=BigInt(value.numerator),d=BigInt(value.denominator),abs=n<0n?-n:n;
  const rounded=(abs+d/2n)/d;
  return (abs%d===0n?'':'≈ ')+formatRepairKopecks((n<0n?-rounded:rounded).toString());
}

export type RepairCostCapabilityView={accessRevision:string;options:RepairCostOption[]};
export function decodeRepairCostCapability(raw:unknown,ownerId:string):RepairCostCapabilityView|null{
  if(!obj(raw)||raw.enabled!==true||raw.organizationId!==ownerId||!key(raw.accessRevision)||
    !Array.isArray(raw.options)||raw.options.length===0||raw.options.length>100)return null;
  const options:RepairCostOption[]=[];
  for(const item of raw.options){
    if(!obj(item)||!key(item.cohortKey)||!key(item.label)||!key(item.workScopeId)||!key(item.vehicleClassId)||
      !count(item.minimumSample)||item.minimumSample===0)return null;
    options.push({cohortKey:item.cohortKey,label:item.label,workScopeId:item.workScopeId,
      vehicleClassId:item.vehicleClassId,minimumSample:item.minimumSample});
  }
  if(!validRepairCostOptions(options))return null;
  return {accessRevision:raw.accessRevision,options};
}
