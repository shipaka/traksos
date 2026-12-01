import type {Db, Queryable} from '../db/index.ts';
import type {Notifier} from './notify.ts';
import type {PushMessage} from '../providers/push.ts';
import {decideNextWorkAdvisory, type NextWorkPolicy, type NextWorkSnapshot} from '../domain/nextWorkAdvisory.ts';

export interface CompletionTrigger {
  readonly performerId: string;
  readonly completedOrderId: string;
}
export interface AdvisoryReservation extends CompletionTrigger {
  readonly offerId: string;
  readonly suggestedOrderId: string;
  readonly offerKey: string;
  readonly completionKey: string;
}
/** Internal-only provider: never build evidence from a client request.
 * All reads and reservations use the provided transaction and canonical
 * dispatch/account/order lock order. No network or external side effects in tx.
 */
export interface NextWorkNotificationAuthority {
  /** Return null unless current account, completion, consent and offer access
   * are proven under the same locks used by ordinary dispatch. */
  readLocked(q: Queryable, trigger: CompletionTrigger): Promise<NextWorkSnapshot|null>;
  /** Atomically reserve BOTH keys, including exclusion with ordinary dispatch.
   * Must fail without partial writes when either key was used. Reservations must
   * survive deletion/reading of inbox entries, but roll back with failed inserts.
   * Must also recheck offer validity, access and availability before claiming. */
  reserveLocked(q: Queryable, reservation: AdvisoryReservation): Promise<boolean>;
  /** Fresh post-commit check of live account, consent and exact offer eligibility.
   * Ignore this advisory's own reservation for this check, not other dispatch.
   * No guarantee against a state change after the check; payload is generic. */
  mayDeliver(reservation: AdvisoryReservation): Promise<boolean>;
}

export type NextWorkNotificationResult =
  | {kind:'skipped'; reason:string}
  | {kind:'stored'; delivery:'attempted'|'suppressed'|'failed'};

const validId=(x:string)=>typeof x==='string' && /^[a-zA-Z0-9_-]{1,128}$/.test(x);
const message=(ttlSeconds=60):PushMessage=>({
  kind:'normal',title:'Следующая заявка',
  body:'Проверьте доступные предложения в кабинете мастера. Наличие заявки могло измениться.',
  data:{type:'next_work_advisory'},ttlSeconds,
});

/** Explicitly composed, default-off service; no caller or scheduler is installed
 * by this module. Storage failure is propagated so the owner can reconcile.
 * Only newly committed inbox entries may trigger best-effort delivery. */
export class NextWorkNotificationService {
  constructor(
    private readonly db:Db,
    private readonly authority:NextWorkNotificationAuthority,
    private readonly notifier:Pick<Notifier,'deliverStored'>,
    private readonly policy:NextWorkPolicy,
    private readonly now:()=>number=Date.now,
  ){}

  async afterCompletion(trigger:CompletionTrigger):Promise<NextWorkNotificationResult>{
    if(this.policy.enabled!==true) return {kind:'skipped',reason:'disabled'};
    if(this.db.driver!=='pg') return {kind:'skipped',reason:'unsupported_storage'};
    if(!validId(trigger.performerId)||!validId(trigger.completedOrderId))
      return {kind:'skipped',reason:'invalid_trigger'};
    // Copy primitive keys before awaiting a provider.
    const expected:CompletionTrigger=Object.freeze({...trigger});
    const result=await this.db.tx(async q=>{
      const s=await this.authority.readLocked(q,expected);
      if(!s||s.performer.id!==expected.performerId||
         s.completion.performerId!==expected.performerId||
         s.completion.orderId!==expected.completedOrderId)
        return {kind:'skipped',reason:'unverified_trigger'} as const;
      const decisionAtMs=this.now();
      const decision=decideNextWorkAdvisory(s,this.policy,decisionAtMs);
      if(decision.kind==='skip') return {kind:'skipped',reason:decision.reason} as const;
      // Copy the exact selected deadline before awaiting the reservation provider.
      const selected=s.offers.find(o=>o.offerId===decision.offerId&&o.orderId===decision.orderId&&o.performerId===decision.performerId);
      const deadlineMs=selected?.validUntilMs;
      if(deadlineMs===undefined||!Number.isSafeInteger(deadlineMs)||deadlineMs<=decisionAtMs)
        return {kind:'skipped',reason:'invalid_offer_deadline'} as const;
      const reservation:AdvisoryReservation=Object.freeze({
        ...expected,offerId:decision.offerId,suggestedOrderId:decision.orderId,
        offerKey:decision.dedupKey,
        completionKey:'next-work-completion:v1:'+expected.performerId+':'+expected.completedOrderId,
      });
      if(await this.authority.reserveLocked(q,reservation)!==true)
        return {kind:'skipped',reason:'already_claimed_or_ineligible'} as const;
      const msg=message();
      await q.query(
        'insert into notifications(user_id,kind,title,body,data) values ($1,$2,$3,$4,$5::jsonb)',
        [expected.performerId,'next_work_advisory',msg.title,msg.body,JSON.stringify(msg.data)],
      );
      return {kind:'committed_candidate',reservation,deadlineMs,decisionAtMs} as const;
    });
    if(result.kind==='skipped') return result;
    // Do not call provider or notifier inside the retryable database callback.
    try{
      const before=this.now();
      if(!Number.isSafeInteger(before)||before<result.decisionAtMs||result.deadlineMs-before<1000)
        return {kind:'stored',delivery:'suppressed'};
      if(await this.authority.mayDeliver(result.reservation)!==true)
        return {kind:'stored',delivery:'suppressed'};
      // Never round up remaining validity, or extend the original offer deadline.
      // The final transport race remains possible; this is a generic reminder.
      const after=this.now();
      if(!Number.isSafeInteger(after)||after<before||result.deadlineMs-after<1000)
        return {kind:'stored',delivery:'suppressed'};
      const ttlSeconds=Math.min(60,Math.floor((result.deadlineMs-after)/1000));
      await this.notifier.deliverStored([result.reservation.performerId],
        {type:'next_work_advisory'},message(ttlSeconds));
      // The existing notifier may internally swallow push transport failures.
      return {kind:'stored',delivery:'attempted'};
    }catch{
      return {kind:'stored',delivery:'failed'};
    }
  }
}
