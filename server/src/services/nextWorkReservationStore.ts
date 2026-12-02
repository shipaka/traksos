import type {Queryable} from '../db/index.ts';
import type {AdvisoryReservation} from './nextWorkNotification.ts';

const uuid=(x:string)=>typeof x==='string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(x);
export interface DispatchAdvisoryEvidence {
  status:string;
  sentAt:string|Date|null;
  ringUntil:string|Date|null;
}
const timestamp=(x:string|Date|null)=>x===null?NaN:new Date(x).getTime();

/** Existing ringNext/auction set sent_at before the ordinary call.
 * It records a dispatch attempt, NOT confirmed delivery. A queued row is
 * not an actionable offer. Do not retry an uncertain standard call here.
 */
export function canConsiderUnsentOffer(row:DispatchAdvisoryEvidence, nowMs:number):boolean {
  return Number.isSafeInteger(nowMs)&&nowMs>=0&&
    (row.status==='ringing'||row.status==='bidding')&&row.sentAt===null&&
    timestamp(row.ringUntil)>nowMs;
}

export type LockedDispatchEligibility = (q:Queryable,r:AdvisoryReservation)=>Promise<boolean>;

/** Candidate storage component, not a complete notification authority.
 * Caller must hold canonical account/completion/dispatch locks and prove
 * shared exclusion with ordinary dispatch BEFORE using this component.
 * No normal call may be suppressed by this table alone.
 * The eligibility callback is mandatory, read-only and same-transaction.
 * No standalone transaction; successful reservation and inbox must commit
 * together. Do not install the candidate SQL before release approval.
 */
export class NextWorkReservationStore {
  constructor(private readonly eligibleLocked:LockedDispatchEligibility){}

  async reserveLocked(q:Queryable,r:AdvisoryReservation):Promise<boolean>{
    const x=Object.freeze({...r});
    if(!uuid(x.performerId)||!uuid(x.completedOrderId)||!uuid(x.suggestedOrderId)||!uuid(x.offerId)||
      x.completedOrderId===x.suggestedOrderId||
      x.offerKey!=='next-work:v1:'+x.performerId+':'+x.offerId||
      x.completionKey!=='next-work-completion:v1:'+x.performerId+':'+x.completedOrderId) return false;

    // Acquired inside the canonical transaction, not as a substitute for its
    // broader lock order. Re-read the exact completion and current dispatch row.
    const params=[x.performerId,x.completedOrderId,x.offerId,x.suggestedOrderId];
    const proof=await q.one<{ok:boolean}>(`
      select true as ok
        from order_dispatch d
        join orders o on o.id=d.order_id
        join orders c on c.id=$2
       where d.performer_id=$1 and d.id=$3 and d.order_id=$4
         and c.performer_id=$1 and c.status='completed' and c.completed_at is not null
         and o.status='searching' and d.status in ('ringing','bidding')
         and d.sent_at is null and d.ring_until>clock_timestamp()
       for update of d,o,c`,params);
    if(proof?.ok!==true||await this.eligibleLocked(q,x)!==true) return false;

    // Single row with two uniqueness constraints: a conflict on either
    // cannot leave one key claimed while returning false for the other.
    // Recheck expiry with the database clock after the authority check.
    const inserted=await q.one<{ok:boolean}>(`
      insert into next_work_advisory_reservations
        (performer_id,completed_order_id,dispatch_id,suggested_order_id)
      select $1,$2,d.id,d.order_id
        from order_dispatch d join orders o on o.id=d.order_id
       where d.id=$3 and d.performer_id=$1 and d.order_id=$4
         and o.status='searching' and d.status in ('ringing','bidding')
         and d.sent_at is null and d.ring_until>clock_timestamp()
      on conflict do nothing returning true as ok`,params);
    return inserted?.ok===true;
  }
}
