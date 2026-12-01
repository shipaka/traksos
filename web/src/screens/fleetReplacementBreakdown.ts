import type {ScenarioRequest} from './fleetReplacementView.ts';

type Range = {low:number; high:number};
const zero:Range={low:0,high:0};
const minus=(a:Range|null,b:Range|null):Range|null=>
  a&&b?{low:a.low-b.high,high:a.high-b.low}:null;
const negate=(a:Range|null):Range|null=>a?{low:-a.high,high:-a.low}:null;
const known=(a:Range|null):a is Range=>a!==null;

export type ReplacementCostDriver =
  'maintenance'|'operation'|'downtime'|'other'|'residualSale'|'purchase'|'immediateSale';

/** Nominal monthly average, rounded outwards in whole kopecks.
 * This is not a payment schedule. Negative net costs are valid.
 */
export function nominalMonthlyAverage(value:Range|null,months:number):Range|null {
  if(!value||!Number.isInteger(months)||months<1||months>120||
    !Number.isSafeInteger(value.low)||!Number.isSafeInteger(value.high)||value.low>value.high)return null;
  const n=BigInt(months);
  const a=BigInt(value.low),b=BigInt(value.high);
  // BigInt division truncates toward zero; adjust the signed remainder.
  return {low:Number(a/n-(a%n<0n?1n:0n)),high:Number(b/n+(b%n>0n?1n:0n))};
}

/** Explain already entered assumptions; no inferred prices or cash balances. */
export function replacementCostBreakdown(s:ScenarioRequest['scenario']) {
  const k=s.keep,r=s.replace;
  const rows:{key:ReplacementCostDriver;difference:Range|null}[]=[
    ...(['maintenance','operation','downtime','other'] as const).map(key=>({key,difference:minus(r[key],k[key])})),
    {key:'residualSale',difference:minus(k.residualSale,r.residualSale)},
    {key:'purchase',difference:minus(r.purchase,zero)},
    {key:'immediateSale',difference:negate(r.immediateSale)},
  ];
  const values=rows.map(row=>row.difference);
  const delta=values.every(known)?values.reduce((sum,value)=>({
    low:sum.low+value.low,high:sum.high+value.high,
  }),zero):null;
  return {rows,delta,
    // Sale proceeds may not arrive before purchase: this is not funding need.
    acquisitionNet:minus(r.purchase,r.immediateSale),
    missing:rows.filter(row=>row.difference===null).map(row=>row.key),
  };
}
