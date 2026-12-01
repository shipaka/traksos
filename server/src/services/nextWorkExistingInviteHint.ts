import type {Db, Queryable} from '../db/index.ts';

export interface InviteHintScope {
  readonly performerId:string;
  readonly completedOrderId:string;
  /** Internal SHA-256 of the authenticated bearer, never a body/query field. */
  readonly sessionHash:string;
}
export interface InviteHintPolicy {
  enabled:boolean;
  completionWindowMs:number;
}
export interface InviteHintAuthority {
  /** Mandatory current session, performer role, opt-in and canonical eligibility
   * for this exact already-invited dispatch. Use the same transaction, with
   * read-only checks and canonical lock order. Never infer delivery from sent_at. */
  mayShow(q:Queryable,scope:InviteHintScope,dispatchId:string,orderId:string):Promise<boolean>;
}
export type InviteHint = {kind:'hidden'} | {kind:'existing_invite'; expiresAtMs:number};
interface Evidence {
  dispatch_id:string;
  order_id:string;
  expires_ms:string|number;
  observed_ms:string|number;
}
const hidden=():InviteHint=>({kind:'hidden'});
const uuid=(x:unknown):x is string=>typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(x);
function integer(x:unknown):number {
  if(typeof x!=='number'&&(typeof x!=='string'||!/^\d{1,16}$/.test(x)))return NaN;
  const n=Number(x);return Number.isSafeInteger(n)&&n>=0?n:NaN;
}

/** Read-only candidate for an already existing ordinary invitation.
 * No push, no inbox insertion, no new offer or acceptance. An active ringing
 * row is necessary but not sufficient: independent live authority is mandatory.
 * Not mounted. This is a conservative cabinet hint, not a notification trigger.
 */
export class NextWorkExistingInviteHint {
  constructor(private readonly db:Db,private readonly authority:InviteHintAuthority,
    private readonly policy:InviteHintPolicy){}
  async read(scope:InviteHintScope):Promise<InviteHint>{
    if(this.policy.enabled!==true||this.db.driver!=='pg')return hidden();
    const window=this.policy.completionWindowMs;
    if(!Number.isSafeInteger(window)||window<=0||!uuid(scope.performerId)||
      !uuid(scope.completedOrderId)||typeof scope.sessionHash!=='string'||
      !/^[0-9a-f]{64}$/.test(scope.sessionHash))return hidden();
    const x=Object.freeze({...scope});
    return this.db.tx(async q=>{
      const read=async(dispatchId:string|null)=>q.one<Evidence>(`
        select d.id as dispatch_id,o.id as order_id,
          floor(extract(epoch from least(d.ring_until,c.completed_at+
            $3::bigint*interval '1 millisecond'))*1000)::bigint as expires_ms,
          floor(extract(epoch from clock_timestamp())*1000)::bigint as observed_ms
        from order_dispatch d
        join orders o on o.id=d.order_id
        join orders c on c.id=$2
        join performer_profiles p on p.user_id=d.performer_id
        join users u on u.id=d.performer_id
        join sessions s on s.user_id=u.id and s.token_hash=$5
        where d.performer_id=$1 and c.performer_id=$1
          and s.expires_at>clock_timestamp() and u.status='active'
          and 'master'=any(u.roles) and u.admin_preview_until is null
          and c.status='completed' and c.completed_at is not null
          and c.completed_at<=clock_timestamp()
          and c.completed_at+$3::bigint*interval '1 millisecond'>clock_timestamp()
          and o.id<>c.id and o.status='searching' and o.performer_id is null
          and d.status='ringing' and d.sent_at is not null
          and d.ring_until>clock_timestamp()
          and p.line_status='online' and p.paused is false
          and ($4::uuid is null or d.id=$4::uuid)
          and not exists(select 1 from orders busy where busy.performer_id=$1
            and busy.status in ('accepted','en_route','arrived','working','awaiting_confirmation'))
          and not exists(select 1 from performer_time_reservations r where r.performer_id=$1
            and r.status='confirmed' and r.ends_at>clock_timestamp())
        order by d.sent_at,d.id limit 1`,[x.performerId,x.completedOrderId,window,dispatchId,x.sessionHash]);
      const first=await read(null);
      if(!first||!uuid(first.dispatch_id)||!uuid(first.order_id)||
        first.order_id===x.completedOrderId)return hidden();
      const until=integer(first.expires_ms),observed=integer(first.observed_ms);
      if(!Number.isFinite(until)||!Number.isFinite(observed)||until<=observed)return hidden();
      if(await this.authority.mayShow(q,x,first.dispatch_id,first.order_id)!==true)return hidden();
      // Re-read the same invite after authorization, never substitute another.
      const last=await read(first.dispatch_id);
      if(!last||last.dispatch_id!==first.dispatch_id||last.order_id!==first.order_id)return hidden();
      const latest=integer(last.observed_ms),lastUntil=integer(last.expires_ms);
      if(!Number.isFinite(latest)||!Number.isFinite(lastUntil)||latest<observed||
        lastUntil!==until||lastUntil<=latest)return hidden();
      if(await this.authority.mayShow(q,x,first.dispatch_id,first.order_id)!==true)return hidden();
      // The final authorization callback can consume the remaining deadline.
      // Re-read the same invite after it; a different or extended invite is
      // not a substitute for the one authorized above.
      const final=await read(first.dispatch_id);
      if(!final||final.dispatch_id!==first.dispatch_id||final.order_id!==first.order_id)return hidden();
      const finalObserved=integer(final.observed_ms),finalUntil=integer(final.expires_ms);
      if(!Number.isFinite(finalObserved)||!Number.isFinite(finalUntil)||finalObserved<latest||
        finalUntil!==until||finalUntil<=finalObserved)return hidden();
      // This bounds evidence at the last DB read, not at delivery/rendering.
      // Parent must invalidate on session/availability change and expiry.
      return {kind:'existing_invite',expiresAtMs:until};
    });
  }
}
