import type { FleetCostSelection } from './fleetCostSelection.ts';
import { buildFleetCostSelection } from './fleetCostSelection.ts';

export const replacementFields = ['maintenance','operation','downtime','other','residualSale'] as const;
export const replaceFields = [...replacementFields,'purchase','immediateSale'] as const;
type Range = {low:number; high:number};
type Running = Record<typeof replacementFields[number],Range|null>;
type Replacement = Record<typeof replaceFields[number],Range|null>;
export type Draft = Record<string,{low:string;high:string}>;
export type ScenarioRequest = {vehicleId:string;periods:FleetCostSelection['periods'];scenario:{
  currency:'RUB';horizonMonths:number;keep:Running;replace:Replacement;
}};
const cap = 1_000_000_000_000;
const obj = (x:unknown):Record<string,unknown>|null => x!==null && typeof x==='object' && !Array.isArray(x)?x as Record<string,unknown>:null;
const exact = (x:Record<string,unknown>,keys:readonly string[]) => Object.keys(x).length===keys.length&&keys.every(k=>Object.prototype.hasOwnProperty.call(x,k));
export function rublesToKopecks(raw:string):number|null {
  if(!/^\d{1,11}([.,]\d{1,2})?$/.test(raw))return null;
  const [whole,fraction='']=raw.replace(',','.').split('.');
  const n=BigInt(whole)*100n+BigInt(fraction.padEnd(2,'0'));
  return n<=BigInt(cap)?Number(n):null;
}
function ranges<K extends string>(keys:readonly K[],draft:Draft):Record<K,Range|null>|null {
  const values={} as Record<K,Range|null>;
  for(const key of keys){
    const v=draft[key];if(!v)return null;
    if(v.low===''&&v.high===''){values[key]=null;continue;}
    const low=rublesToKopecks(v.low),high=rublesToKopecks(v.high);
    if(low===null||high===null||low>high)return null;
    values[key]={low,high};
  }
  return values;
}
export function buildReplacementRequest(selection:FleetCostSelection,allowed:readonly string[],months:string,keep:Draft,replace:Draft):ScenarioRequest|null {
  const selected=buildFleetCostSelection(selection.vehicleIds,allowed,selection.periods);
  if(!selected||selected.vehicleIds.length!==1||!/^\d{1,3}$/.test(months)||Number(months)<1||Number(months)>120)return null;
  const k=ranges(replacementFields,keep),r=ranges(replaceFields,replace);
  if(!k||!r)return null;
  return {vehicleId:selected.vehicleIds[0],periods:selected.periods,scenario:{currency:'RUB',horizonMonths:Number(months),keep:k,replace:r}};
}
const sameRange=(x:unknown,expected:Range|null)=>{
  if(expected===null)return x===null;
  const a=obj(x);return !!a&&exact(a,['low','high'])&&a.low===expected.low&&a.high===expected.high;
};
function sameAssumptions(x:unknown,expected:Running|Replacement,keys:readonly string[]){
  const a=obj(x);return !!a&&exact(a,keys)&&keys.every(k=>sameRange(a[k],(expected as Record<string,Range|null>)[k]));
}
const signedRange=(x:unknown):Range|null=>{
  const a=obj(x);if(!a||!exact(a,['low','high'])||typeof a.low!=='number'||typeof a.high!=='number'||
    !Number.isSafeInteger(a.low)||!Number.isSafeInteger(a.high)||a.low>a.high||
    Math.abs(a.low)>14*cap||Math.abs(a.high)>14*cap)return null;
  return {low:a.low,high:a.high};
};
// Recompute exact bounds from the echoed, request-bound assumptions. A
// coherent but forged pair of net totals and delta is not a valid response.
function netFromAssumptions(expected:Running|Replacement,keys:readonly string[]):Range|null {
  let low=0,high=0;
  for(const key of keys){
    const value=(expected as Record<string,Range|null>)[key];
    if(!value)return null;
    const credit=key==='residualSale'||key==='immediateSale';
    low+=credit?-value.high:value.low;
    high+=credit?-value.low:value.high;
  }
  return {low,high};
}

/** Signed purchase prices at which the two nominal scenarios can be equal.
 * Exclude purchase itself; a missing purchase quote does not prevent this
 * calculation. Negative thresholds are mathematical, not feasible prices.
 * Independent input bounds, no probability, financing or market appraisal.
 */
export function replacementPurchaseThreshold(s:ScenarioRequest['scenario']):Range|null {
  const keep=netFromAssumptions(s.keep,replacementFields);
  const nonPurchase=netFromAssumptions(s.replace,replaceFields.filter(k=>k!=='purchase'));
  if(!keep||!nonPurchase)return null;
  return {low:keep.low-nonPurchase.high,high:keep.high-nonPurchase.low};
}

function readAlternative(x:unknown,expected:Running|Replacement,keys:readonly string[]){
  const a=obj(x),missing=keys.filter(k=>(expected as Record<string,Range|null>)[k]===null);
  if(!a||!exact(a,['netCost','missing'])||!Array.isArray(a.missing)||a.missing.length!==missing.length||
      !missing.every(k=>(a.missing as unknown[]).includes(k)))return null;
  const net=signedRange(a.netCost);
  if(missing.length?a.netCost!==null:!net)return null;
  if(!sameRange(a.netCost,netFromAssumptions(expected,keys)))return null;
  return {netCost:net,missing};
}
export function decodeReplacement(raw:unknown,request:ScenarioRequest){
  const a=obj(raw),f=obj(a?.forecast),h=obj(a?.history),s=request.scenario;
  if(!a||!exact(a,['vehicleId','forecast','history'])||a.vehicleId!==request.vehicleId||!f||!h||
    !exact(f,['currency','horizonMonths','basis','assumptions','historical','keep','replace','replacementMinusKeep','comparison'])||
    f.currency!=='RUB'||f.horizonMonths!==s.horizonMonths||f.basis!=='undiscounted_prospective_assumptions'||f.historical!==null||
    !exact(h,['source','bankVerified','fullCostVerified','periods'])||h.source!=='order_ledger'||h.bankVerified!==false||h.fullCostVerified!==false)return null;
  const assumptions=obj(f.assumptions);
  if(!assumptions||!exact(assumptions,['keep','replace'])||!sameAssumptions(assumptions.keep,s.keep,replacementFields)||
    !sameAssumptions(assumptions.replace,s.replace,replaceFields))return null;
  const keep=readAlternative(f.keep,s.keep,replacementFields),replace=readAlternative(f.replace,s.replace,replaceFields);
  if(!keep||!replace)return null;
  const delta=signedRange(f.replacementMinusKeep);
  const k=keep.netCost,r=replace.netCost;
  if(k&&r){if(!delta||delta.low!==r.low-k.high||delta.high!==r.high-k.low)return null;}
  else if(f.replacementMinusKeep!==null)return null;
  const comparison=!delta?'unavailable':delta.high<0?'replacement_range_lower':delta.low>0?'keep_range_lower':
    delta.low===0&&delta.high===0?'equal':'ranges_overlap_or_touch';
  if(f.comparison!==comparison||!Array.isArray(h.periods)||h.periods.length!==2)return null;
  const history:{from:string;toExclusive:string;observedKopecks:string|null}[]=[];
  for(let i=0;i<2;i++){
    const p=obj(h.periods[i]),expected=request.periods[i];
    if(!p||!exact(p,['from','toExclusive','coverage','observedKopecks'])||p.from!==expected.from||p.toExclusive!==expected.toExclusive||
      (p.coverage!=='partial'&&p.coverage!=='unavailable')||
      (p.observedKopecks!==null&&(p.coverage!=='partial'||typeof p.observedKopecks!=='string'||!/^(0|-?[1-9]\d{0,34})$/.test(p.observedKopecks))))return null;
    history.push({...expected,observedKopecks:p.observedKopecks as string|null});
  }
  return {keep,replace,delta,comparison,history,purchaseThreshold:replacementPurchaseThreshold(s)};
}
