import type {Queryable} from '../db/index.ts';
import {rankCandidates,type Candidate,type DispatchOrder} from '../domain/dispatch.ts';
import {defaultSettings} from '../domain/defaults.ts';
import type {InviteHintAuthority,InviteHintScope} from './nextWorkExistingInviteHint.ts';

interface Evidence {
  candidate:Candidate;
  order:DispatchOrder & {id:string;clientId:string;createdBy:string;region:string|null;vehicleId:string|null;zoneId:string|null};
  observed_ms:string|number;
}
export interface InviteHintResidualPolicy {
  /** Mandatory current independent opt-in and all residual authority checks,
   * including canonical account/session policy, region, vehicle and any
   * restrictions not covered by ordinary ranking. No network or writes.
   * Check exact scope/dispatch/order using the supplied transaction. */
  permits(q:Queryable,scope:InviteHintScope,dispatchId:string,orderId:string):Promise<boolean>;
}
const uuid=(x:unknown):x is string=>typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(x);
const object=(x:unknown):x is Record<string,unknown>=>!!x&&typeof x==='object'&&!Array.isArray(x);
const num=(x:unknown):x is number=>typeof x==='number'&&Number.isFinite(x);
const located=(lat:unknown,lng:unknown)=>num(lat)&&num(lng)&&Math.abs(lat)<=90&&Math.abs(lng)<=180&&(lat!==0||lng!==0);
const ordinary=new Set(['electric','diag','air','autonomy','tyre','hydraulics']);

async function evidence(q:Queryable,scope:InviteHintScope,dispatchId:string,orderId:string){
  const row=await q.one<Evidence>(`
    select jsonb_build_object(
      'user_id',p.user_id,'kind',p.kind,'specialties',p.specialties,
      'brands',p.brands,'is_priority',p.is_priority,'paused',p.paused,
      'line_status',p.line_status,'verification',p.verification,
      'lat',p.lat,'lng',p.lng,'prep_minutes',p.prep_minutes,'rating',u.rating,
      'accepts_group',p.accepts_group,'user_status',u.status,'schedule',p.schedule,
      'off_schedule_until',p.off_schedule_until,'extras',p.extras,
      'cash_debt',(select coalesce(-sum(amount),0)::int from ledger_entries l
        where l.performer_id=p.user_id and l.kind in ('cash_commission','cash_commission_paid'))
    ) as candidate,
    jsonb_build_object('id',o.id,'clientId',o.client_id,'createdBy',o.created_by,
      'service',o.service,'brand',o.brand,'lat',o.lat,'lng',o.lng,
      'group_trip',o.group_trip,'verified_only',o.verified_only,
      'region',o.location_region,'vehicleId',o.vehicle_id,'zoneId',o.zone_id) as "order",
    floor(extract(epoch from clock_timestamp())*1000)::bigint as observed_ms
    from order_dispatch d join orders o on o.id=d.order_id
    join performer_profiles p on p.user_id=d.performer_id
    join users u on u.id=p.user_id join sessions s on s.user_id=u.id and s.token_hash=$5
    join orders c on c.id=$2
    where p.user_id=$1 and d.id=$3 and o.id=$4 and o.id<>c.id
      and c.performer_id=$1 and c.status='completed' and c.completed_at is not null
      and c.completed_at<=clock_timestamp()
      and s.expires_at>clock_timestamp() and u.status='active'
      and 'master'=any(u.roles) and u.admin_preview_until is null
      and p.kind='master' and p.line_status='online' and p.paused is false
      and o.status='searching' and o.performer_id is null
      and o.is_sos is false and o.auction_until is null
      and d.status='ringing' and d.sent_at is not null and d.ring_until>clock_timestamp()
      and o.client_id<>$1 and o.created_by<>$1
      and not exists(select 1 from performer_blocks b where b.client_id=o.client_id and b.performer_id=$1)
      and not exists(select 1 from client_prefs b where b.client_id=o.client_id and b.performer_id=$1 and b.pref='hide')
      and not exists(select 1 from orders b where b.performer_id=$1
        and b.status in ('accepted','en_route','arrived','working','awaiting_confirmation'))
      and not exists(select 1 from performer_time_reservations r where r.performer_id=$1
        and r.status='confirmed' and r.ends_at>clock_timestamp())`,
    [scope.performerId,scope.completedOrderId,dispatchId,orderId,scope.sessionHash]);
  if(!row||!object(row.candidate)||!object(row.order))return null;
  const c=row.candidate,o=row.order;
  const now=typeof row.observed_ms==='number'||(typeof row.observed_ms==='string'&&/^\d{1,15}$/.test(row.observed_ms))
    ?Number(row.observed_ms):NaN;
  if(!Number.isSafeInteger(now)||now<0||now>8640000000000000||c.user_id!==scope.performerId||
    o.id!==orderId||!uuid(o.clientId)||!uuid(o.createdBy)||o.clientId===scope.performerId||
    o.createdBy===scope.performerId||!ordinary.has(o.service)||c.kind!=='master'||
    c.user_status!=='active'||c.line_status!=='online'||c.paused!==false||
    !Array.isArray(c.specialties)||!c.specialties.every(x=>typeof x==='string')||!object(c.brands)||
    typeof o.group_trip!=='boolean'||typeof o.verified_only!=='boolean'||
    typeof c.accepts_group!=='boolean'||typeof c.is_priority!=='boolean'||
    typeof c.verification!=='string'||!Number.isSafeInteger(c.cash_debt)||
    !located(c.lat,c.lng)||!located(o.lat,o.lng))return null;
  // Match existing default/override semantics for these two numeric settings,
  // but do not use SettingsService's cross-transaction five-second cache.
  const settings=await q.query<{key:string;value:unknown}>(
    "select key,value from settings where key in ('dispatch','fees')");
  const seen=new Set<string>();
  let radius=defaultSettings.dispatch.radiusKm,debtLimit=defaultSettings.fees.cashDebtLimit;
  for(const s of settings){
    if(seen.has(s.key)||!object(s.value)||!['dispatch','fees'].includes(s.key))return null;
    seen.add(s.key);
    if(s.key==='dispatch'&&Object.hasOwn(s.value,'radiusKm')){
      if(!num(s.value.radiusKm)||s.value.radiusKm<=0)return null;
      radius=s.value.radiusKm;
    }
    if(s.key==='fees'&&Object.hasOwn(s.value,'cashDebtLimit')){
      if(!Number.isSafeInteger(s.value.cashDebtLimit)||Number(s.value.cashDebtLimit)<0)return null;
      debtLimit=Number(s.value.cashDebtLimit);
    }
  }
  if(rankCandidates(o,[c],{radiusKm:radius,cashDebtLimit:debtLimit,maxCandidates:1,now:new Date(now)})[0]?.user_id!==scope.performerId)
    return null;
  return {now,basis:JSON.stringify([c,o,radius,debtLimit])};
}

/** Ordinary ringing hint eligibility only. The same canonical ranking code
 * is reused on the already selected master, never to choose a new offer.
 * No SOS/auction/consult/tow/ECU or unknown coordinates fallback. */
export class NextWorkInviteEligibility implements InviteHintAuthority {
  constructor(private readonly policy:InviteHintResidualPolicy){}
  async mayShow(q:Queryable,scope:InviteHintScope,dispatchId:string,orderId:string):Promise<boolean>{
    if(!uuid(scope.performerId)||!uuid(scope.completedOrderId)||!uuid(dispatchId)||!uuid(orderId)||
      orderId===scope.completedOrderId||!(/^[0-9a-f]{64}$/.test(scope.sessionHash)))return false;
    const x=Object.freeze({...scope});
    try{
      const before=await evidence(q,x,dispatchId,orderId);
      if(!before||await this.policy.permits(q,x,dispatchId,orderId)!==true)return false;
      const after=await evidence(q,x,dispatchId,orderId);
      return !!after&&after.now>=before.now&&after.basis===before.basis;
    }catch{return false;}
  }
}
