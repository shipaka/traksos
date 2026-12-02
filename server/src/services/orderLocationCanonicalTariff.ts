import {createHash} from 'node:crypto';
import {defaultSettings,type Settings} from '../domain/defaults.ts';
import {estimate,type Estimate,type Tier} from '../domain/pricing.ts';
import {assertRegionalTariff,CoverageError} from '../domain/regionalCoverage.ts';
import type {LockedLocationCalculation} from './orderLocationQuoteStore.ts';

type Row={id:string;client_id:string;performer_id:string|null;status:string;service:string;night:boolean;group_trip:boolean;
  tier:string;zone_id:string;location_region:string|null;lat:number|null;lng:number|null;estimate:unknown;
  call_out_amount:number|null;revision:string;case_root_id:string|null;continuation_of:string|null;consult_of:string|null;
  parallel_consent:unknown;discount_amount:number};
type SettingsRow={value:unknown;revision:string};
const MAX=9223372036854775807n;
const positiveRevision=(v:unknown):v is string=>typeof v==='string'&&/^[1-9][0-9]{0,18}$/.test(v)&&BigInt(v)<=MAX;
const money=(v:unknown):v is number=>typeof v==='number'&&Number.isInteger(v)&&v>=0&&v<=2147483647;
const finite=(v:unknown):v is number=>typeof v==='number'&&Number.isFinite(v)&&v>=0&&v<=100000;
const object=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
const tier=(v:unknown):v is Tier=>v==='eco'||v==='comfort'||v==='pro';
const services=new Set(['electric','air','autonomy','tyre','hydraulics','diag','tow']);
function canonical(v:unknown):unknown{
  if(Array.isArray(v))return v.map(canonical);
  if(object(v))return Object.fromEntries(Object.keys(v).sort().map(k=>[k,canonical(v[k])]));
  return v;
}
function pricing(value:unknown):Settings['pricing']|null{
  if(!object(value))return null;
  // Same shallow section merge as SettingsService, but no cache and no
  // fallback on a malformed/missing explicit pricing row.
  const p={...structuredClone(defaultSettings.pricing),...value};
  if(!Array.isArray(p.zones)||!p.zones.length||p.zones.length>128||!object(p.tiers)||
    !money(p.kmRate)||!money(p.towBase)||!money(p.towKmRate)||!money(p.roundTo)||p.roundTo===0||
    !finite(p.roadFactor)||p.roadFactor===0||!finite(p.nightK)||p.nightK===0||
    !finite(p.groupMinKm)||!finite(p.groupShare)||p.groupShare>1||p.groupShare===0||
    ![30,60].includes(p.billingStepMinutes))return null;
  const seen=new Set<string>();
  for(const z of p.zones){
    if(!object(z)||typeof z.id!=='string'||!z.id||seen.has(z.id)||typeof z.name!=='string'||!z.name||
      !finite(z.km))return null;
    seen.add(z.id);
  }
  for(const t of ['eco','comfort','pro'] as const){
    const v=p.tiers[t];if(!object(v)||!money(v.callOut)||!money(v.hour))return null;
  }
  return p as Settings['pricing'];
}
function validEstimate(e:Estimate):boolean{
  return money(e.callOut)&&money(e.base)&&money(e.road)&&(e.hour===null||money(e.hour))&&
    finite(e.km)&&finite(e.roadKm)&&e.group===false&&typeof e.night==='boolean';
}
function exactEstimate(saved:unknown,e:Estimate):boolean{
  if(!object(saved)||Object.keys(saved).length!==Object.keys(e).length)return false;
  return Object.entries(e).every(([k,v])=>saved[k]===v);
}
/** Narrow candidate for accepted direct standard-price road calls.
 * Caller owns the transaction and T8 locks; no external IO or mutation.
 * Does not authorize a financial or order change. */
export const calculateCanonicalLocationTariff:LockedLocationCalculation=async(q,o,l)=>{
  if(!o||!l||!services.has(o.service)||!o.standaloneRoadCall||!o.reconsentEligible||
    (o.status!=='accepted'&&o.status!=='en_route')||l.regionId!==o.location.regionId||
    (l.regionId!=='spb'&&l.regionId!=='lo')||!Number.isFinite(l.lat)||!Number.isFinite(l.lng))return null;
  const r=await q.one<Row>(`select id,client_id,performer_id,status,service,night,group_trip,tier,zone_id,location_region,
    lat,lng,estimate,call_out_amount,location_guard_revision::text as revision,case_root_id,continuation_of,consult_of,
    parallel_consent,discount_amount from orders where id=$1 and client_id=$2 and performer_id=$3 for update`,
    [o.orderId,o.ownerId,o.performerId]);
  if(!r||r.id!==o.orderId||r.client_id!==o.ownerId||r.performer_id!==o.performerId||r.status!==o.status||
    r.service!==o.service||!positiveRevision(r.revision)||'r:'+r.revision!==o.revision||
    r.zone_id!==o.location.zoneId||r.location_region!==o.location.regionId||r.lat!==o.location.lat||r.lng!==o.location.lng||
    r.call_out_amount!==o.agreedCallOut||!money(r.call_out_amount)||typeof r.night!=='boolean'||r.group_trip!==false||
    !tier(r.tier)||r.case_root_id!==null||r.continuation_of!==null||r.consult_of!==null||
    r.parallel_consent!==null||r.discount_amount!==0)return null;
  // Auction acceptance can freeze a custom amount or hourly price even
  // when the numeric call-out happens to match the public tariff.
  const bid=await q.one<{id:string}>(`select id from bids where order_id=$1 and status='chosen' order by id limit 1 for update`,[o.orderId]);
  if(bid)return null;
  const dispatch=await q.one<{id:string}>(`select id from order_dispatch
    where order_id=$1 and performer_id=$2 and status='accepted' for update`,[o.orderId,o.performerId]);
  if(!dispatch)return null;
  try{
    assertRegionalTariff({service:r.service,regionId:l.regionId,zoneId:l.zoneId,lat:l.lat,lng:l.lng},true);
    assertRegionalTariff({service:r.service,regionId:l.regionId,zoneId:r.zone_id,lat:r.lat,lng:r.lng},true);
  }catch(e){if(e instanceof CoverageError)return null;throw e;}
  // Existing SettingsService.set takes exactly this key before reading/upserting.
  await q.query('select pg_advisory_xact_lock(hashtext($1))',['traksos-settings:pricing']);
  const setting=await q.one<SettingsRow>(`select value,location_tariff_revision::text as revision
    from settings where key='pricing' for update`);
  if(!setting||!positiveRevision(setting.revision))return null;
  const p=pricing(setting.value);
  if(!p||!p.zones.some(z=>z.id===r.zone_id)||!p.zones.some(z=>z.id===l.zoneId))return null;
  const before=estimate(p,{service:r.service,tier:r.tier,zoneId:r.zone_id,night:r.night,group:false});
  if(!validEstimate(before)||before.callOut!==r.call_out_amount||!exactEstimate(r.estimate,before))return null;
  const after=estimate(p,{service:r.service,tier:r.tier,zoneId:l.zoneId,night:r.night,group:false});
  if(!validEstimate(after)||after.hour!==before.hour)return null;
  // Revision detects settings ABA, digest also covers effective defaults and
  // code contract version. Bump version when pricing semantics change.
  const digest=createHash('sha256').update(JSON.stringify(['location-tariff-estimate-v1',canonical(p)])).digest('hex');
  return {tariffRevision:'t:'+setting.revision+':'+digest,callOut:after.callOut,verified:true};
};
