import type {Queryable} from '../db/index.ts';
import type {InviteHintScope} from './nextWorkExistingInviteHint.ts';
import type {InviteHintResidualPolicy} from './nextWorkInviteEligibility.ts';

export interface OrdinaryInviteProofPolicy{enabled:boolean;maxLocationAgeMs:number}
export function validOrdinaryInviteProofPolicy(p:OrdinaryInviteProofPolicy|undefined):p is OrdinaryInviteProofPolicy{
  return p?.enabled===true&&Number.isSafeInteger(p.maxLocationAgeMs)&&p.maxLocationAgeMs>0&&p.maxLocationAgeMs<=300000;
}
const uuid=(x:unknown):x is string=>typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(x);
function integer(x:unknown):number{
  if(typeof x!=='number'&&(typeof x!=='string'||!/^\d{1,15}$/.test(x)))return NaN;
  const n=Number(x);return Number.isSafeInteger(n)&&n>=0?n:NaN;
}
interface Proof{
  performer_id:string;completed_id:string;dispatch_id:string;order_id:string;
  location_ms:string|number;observed_ms:string|number;session_ms:string|number;
  completed_ms:string|number;ring_ms:string|number;sent_ms:string|number;
  lat:number;lng:number;target_lat:number;target_lng:number;
  closure:'none'|'accepted';service:string;region:string;zone:string;
  consent_revision?:string|number|null;consent_terms?:string|null;consent_enabled?:boolean|null;
}
const ordinary=new Set(['electric','diag','air','autonomy','tyre','hydraulics']);
const position=(a:number,b:number)=>typeof a==='number'&&typeof b==='number'&&Number.isFinite(a)&&Number.isFinite(b)&&Math.abs(a)<=90&&Math.abs(b)<=180&&(a!==0||b!==0);
export interface OrdinaryReadWindow{termsVersion:string;completionWindowMs:number}
/** Shared source for both the outer hint read and the residual eligibility
 * gate. Window is mandatory for hint publication; residual-only reads do
 * not independently authorize publication or consent. */
export async function readNextWorkOrdinaryEvidence(q:Queryable,s:InviteHintScope,d:string|null,o:string|null,age:number,window?:OrdinaryReadWindow){
  const r=await q.one<Proof>(`
    select p.user_id as performer_id,c.id as completed_id,d.id as dispatch_id,o.id as order_id,
      floor(extract(epoch from p.location_at)*1000)::bigint as location_ms,
      floor(extract(epoch from clock_timestamp())*1000)::bigint as observed_ms,
      floor(extract(epoch from t.expires_at)*1000)::bigint as session_ms,
      floor(extract(epoch from c.completed_at)*1000)::bigint as completed_ms,
      floor(extract(epoch from d.ring_until)*1000)::bigint as ring_ms,
      floor(extract(epoch from d.sent_at)*1000)::bigint as sent_ms,
      p.lat::float8 as lat,p.lng::float8 as lng,o.lat::float8 as target_lat,o.lng::float8 as target_lng,
      case when uc.order_id is null then 'none' else uc.status end as closure,
      o.service,o.location_region as region,o.zone_id as zone,
      consent.revision as consent_revision,consent.terms_version as consent_terms,consent.enabled as consent_enabled
    from performer_profiles p join users u on u.id=p.user_id
      join sessions t on t.user_id=u.id and t.token_hash=$5
      join orders c on c.id=$2 and c.performer_id=p.user_id
      left join order_unilateral_closures uc on uc.order_id=c.id
      join order_dispatch d on d.performer_id=p.user_id and ($3::uuid is null or d.id=$3::uuid)
      join orders o on o.id=d.order_id and ($4::uuid is null or o.id=$4::uuid)
      left join next_work_invite_consent consent on consent.performer_id=p.user_id
    where p.user_id=$1 and p.kind='master' and p.line_status='online' and p.paused is false
      and u.status='active' and u.deleted_at is null and u.delete_requested_at is null
      and u.owner_id is null and u.admin_preview_until is null
      and 'master'=any(u.roles) and not ('admin'=any(u.roles) or 'moderator'=any(u.roles))
      and t.expires_at>clock_timestamp()
      and ($7::text is null or (consent.enabled is true and consent.terms_version=$7 and consent.revision>0))
      and p.location_at is not null and p.location_at<=clock_timestamp()
      and p.location_at+($6::bigint*interval '1 millisecond')>clock_timestamp()
      and c.status='completed' and c.completed_at is not null and c.completed_at<=clock_timestamp()
      and ($8::bigint is null or c.completed_at+$8::bigint*interval '1 millisecond'>clock_timestamp())
      and (uc.order_id is null or uc.status='accepted')
      and o.id<>c.id and o.status='searching' and o.performer_id is null
      and o.is_sos is false and o.auction_until is null
      and o.service in ('electric','diag','air','autonomy','tyre','hydraulics')
      and o.continuation_of is null and o.consult_of is null and o.parallel_consent is null
      and o.continuation_recommendation_id is null
      and (o.case_root_id is null or o.case_root_id=o.id)
      and not exists(select 1 from orders child where child.id<>o.id and
        (child.continuation_of=o.id or child.consult_of=o.id or child.case_root_id=o.id))
      and d.status='ringing' and d.sent_at is not null and d.sent_at<=clock_timestamp()
      and d.ring_until>clock_timestamp()
      and not exists(select 1 from orders b where b.performer_id=p.user_id
        and b.status in ('accepted','en_route','arrived','working','awaiting_confirmation'))
      and not exists(select 1 from performer_time_reservations r where r.performer_id=p.user_id
        and r.status='confirmed' and r.ends_at>clock_timestamp())
    order by d.sent_at,d.id limit 1`,
    [s.performerId,s.completedOrderId,d,o,s.sessionHash,age,window?.termsVersion??null,window?.completionWindowMs??null]);
  if(!r||r.performer_id!==s.performerId||r.completed_id!==s.completedOrderId||!uuid(r.dispatch_id)||!uuid(r.order_id)||
    r.order_id===s.completedOrderId||(d!==null&&r.dispatch_id!==d)||(o!==null&&r.order_id!==o)||
    !position(r.lat,r.lng)||!position(r.target_lat,r.target_lng)||
    !['none','accepted'].includes(r.closure)||!ordinary.has(r.service)||
    !['spb','lo'].includes(r.region)||typeof r.zone!=='string'||!r.zone.trim())return null;
  const location=integer(r.location_ms),now=integer(r.observed_ms),session=integer(r.session_ms),
    completed=integer(r.completed_ms),ring=integer(r.ring_ms),sent=integer(r.sent_ms);
  if(![location,now,session,completed,ring,sent].every(Number.isFinite)||location>now||
    now-location>=age||completed>now||sent>now||ring<=now||session<=now)return null;
  const revision=window?integer(r.consent_revision):null;
  if(window&&(revision===null||!Number.isSafeInteger(revision)||revision<1||
    r.consent_enabled!==true||r.consent_terms!==window.termsVersion))return null;
  const expires=Math.min(session,ring,location+age,window?completed+window.completionWindowMs:Infinity);
  if(!Number.isSafeInteger(expires)||expires<=now)return null;
  return {dispatchId:r.dispatch_id,orderId:r.order_id,now,expires,
    basis:JSON.stringify([r.performer_id,r.completed_id,r.dispatch_id,r.order_id,location,
    session,completed,ring,sent,r.lat,r.lng,r.target_lat,r.target_lng,r.closure,r.service,r.region,r.zone,
    revision,window?.termsVersion??null])};
}
/** Conservative ordinary invitation evidence. Independent service-area and
 * account/intent policy remains mandatory. A stored location is not proof
 * of real GPS or consent; no new ranking, dispatch, or acceptance. */
export class NextWorkOrdinaryInviteProof implements InviteHintResidualPolicy{
  constructor(private readonly independent:InviteHintResidualPolicy,private readonly policy:OrdinaryInviteProofPolicy){}
  async permits(q:Queryable,s:InviteHintScope,d:string,o:string):Promise<boolean>{
    const p={...this.policy},scope=Object.freeze({...s});
    if(!validOrdinaryInviteProofPolicy(p)||!uuid(scope.performerId)||!uuid(scope.completedOrderId)||
      !uuid(d)||!uuid(o)||o===scope.completedOrderId||typeof scope.sessionHash!=='string'||
      !/^[0-9a-f]{64}$/.test(scope.sessionHash))return false;
    try{
      const before=await readNextWorkOrdinaryEvidence(q,scope,d,o,p.maxLocationAgeMs);
      if(!before||await this.independent.permits(q,scope,d,o)!==true)return false;
      const after=await readNextWorkOrdinaryEvidence(q,scope,d,o,p.maxLocationAgeMs);
      return !!after&&after.now>=before.now&&after.basis===before.basis&&
        this.policy.enabled===true&&this.policy.maxLocationAgeMs===p.maxLocationAgeMs;
    }catch{return false;}
  }
}
