import type {Queryable} from '../db/index.ts';
import {defaultSettings,type Settings} from '../domain/defaults.ts';
import {calculateDistantCompensation,type DistantCompensation} from '../domain/sosDistantCompensation.ts';
import {parseDistantOfferTerms,type DistantOfferTerms} from '../domain/sosDistantConsent.ts';
import type {DistantPriceEvidence} from '../domain/sosDistantPrice.ts';

const object=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
const numeric=(v:unknown):number=>typeof v==='number'?v:
  typeof v==='string'&&/^-?\d+(\.\d+)?$/.test(v)?Number(v):NaN;

/** Read the same defaults and stored overrides as SettingsService, without
 * its five-second cache. Use its existing advisory locks, including absent
 * settings rows, so a first admin INSERT cannot slip between read and commit. */
export async function lockedDistantSettings(q:Queryable){
  for(const key of ['dispatch','fees'])await q.query(
    'select pg_advisory_xact_lock(hashtext($1))',['traksos-settings:'+key]);
  const rows=await q.query<{key:string;value:unknown}>(
    "select key,value from settings where key in ('dispatch','fees') for share");
  const result={dispatch:structuredClone(defaultSettings.dispatch),fees:structuredClone(defaultSettings.fees)};
  for(const row of rows){
    if(row.key==='dispatch'&&object(row.value))Object.assign(result.dispatch,row.value);
    if(row.key==='fees'&&object(row.value))Object.assign(result.fees,row.value);
  }
  return result;
}
interface OrderQuoteRow {
  estimate:unknown;client_fee_pct:unknown;commission_pct_override:unknown;
  created_at:Date|string;client_id:string;service:string;status:string;is_sos:boolean;
}
export interface CanonicalDistantQuote {
  price:DistantPriceEvidence;
  compensation:DistantCompensation;
}
/** Call with the order and performer profile already locked. This is the
 * ordinary auction corridor, not an invented distant tariff. */
export async function readCanonicalDistantQuote(q:Queryable,t:DistantOfferTerms,gross:number,
  settings?:Pick<Settings,'dispatch'|'fees'>):Promise<CanonicalDistantQuote|null>{
  const order=await q.one<OrderQuoteRow>(`select estimate,client_fee_pct,commission_pct_override,
    created_at,client_id,service,status,is_sos from orders where id=$1`,[t.orderId]);
  const worker=await q.one<{is_priority:boolean}>(
    'select is_priority from performer_profiles where user_id=$1',[t.performerId]);
  if(!order||!worker||!object(order.estimate)||order.client_id!==t.customerId||
    order.service!==t.service||order.status!=='no_performer'||order.is_sos!==true||
    typeof worker.is_priority!=='boolean')return null;
  const cfg=settings??await lockedDistantSettings(q);
  const price:DistantPriceEvidence={usualCallOutKopecks:numeric(order.estimate.callOut),
    performerCallOutKopecks:gross,clientFeePct:numeric(order.client_fee_pct),
    offerFloor:cfg.dispatch.offerFloor,offerCeil:cfg.dispatch.offerCeil};
  const compensation=calculateDistantCompensation({...price,fees:cfg.fees,priority:worker.is_priority,
    orderCreatedAt:new Date(order.created_at),
    commissionOverridePct:order.commission_pct_override===null?null:numeric(order.commission_pct_override)});
  if(!compensation||compensation.customerTotalKopecks!==t.callOutTotalKopecks)return null;
  return {price,compensation};
}
export function sameDistantCompensation(a:unknown,b:DistantCompensation){
  return object(a)&&Object.keys(a).length===5&&
    Object.entries(b).every(([key,value])=>Object.hasOwn(a,key)&&a[key]===value);
}

/** Snapshot is immutable; its UUID is part of the exact performer/customer
 * terms. Live price policy must still produce precisely the same economics. */
export async function readApprovedDistantQuote(q:Queryable,t:DistantOfferTerms){
  const row=await q.one<{terms:unknown;compensation:unknown;gross:string}>(
    `select terms,compensation,gross_call_out_kopecks::text as gross from sos_distant_price_snapshots
      where id=$1 and order_id=$2 and performer_id=$3 and offer_id=$4 and revision=$5 for share`,
    [t.pricingSnapshotId,t.orderId,t.performerId,t.offerId,t.revision]);
  const parsed=parseDistantOfferTerms(row?.terms);
  if(!row||!parsed.success||JSON.stringify(parsed.data)!==JSON.stringify(t))return null;
  const quote=await readCanonicalDistantQuote(q,t,numeric(row.gross));
  if(!quote||!sameDistantCompensation(row.compensation,quote.compensation))return null;
  return quote;
}

/** Decode immutable historic economics without claiming that current settings
 * still approve them. All amounts are exact minor units and capped fees. */
export function decodeDistantCompensation(raw:unknown,total:number):DistantCompensation|null{
  if(!object(raw)||Object.keys(raw).length!==5)return null;
  const keys=['grossCallOutKopecks','clientFeeKopecks','customerTotalKopecks',
    'performerCommissionKopecks','performerNetCallOutKopecks'] as const;
  if(!keys.every(k=>Object.hasOwn(raw,k)&&typeof raw[k]==='number'&&Number.isSafeInteger(raw[k])&&Number(raw[k])>=0))return null;
  const c=Object.fromEntries(keys.map(k=>[k,raw[k]])) as unknown as DistantCompensation;
  if(c.customerTotalKopecks!==total||c.grossCallOutKopecks+c.clientFeeKopecks!==total||
    c.clientFeeKopecks>500000||c.performerCommissionKopecks>500000||
    c.clientFeeKopecks>c.grossCallOutKopecks||c.performerCommissionKopecks>c.grossCallOutKopecks||
    c.grossCallOutKopecks-c.performerCommissionKopecks!==c.performerNetCallOutKopecks)return null;
  return c;
}
