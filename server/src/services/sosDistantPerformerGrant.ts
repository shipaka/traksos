import {z} from 'zod';
import type {Db,Queryable} from '../db/index.ts';
import {bad,conflict,HttpError} from '../http/router.ts';
import {sha256} from '../util.ts';
import {parseDistantOfferTerms,type DistantOfferTerms} from '../domain/sosDistantConsent.ts';
import {performerKindFor} from '../domain/dispatch.ts';
import type {DistantCompensation} from '../domain/sosDistantCompensation.ts';
import type {SosDistantOfferStore} from './sosDistantOfferStore.ts';

const id=z.string().uuid();
const revision=z.number().int().positive().max(Number.MAX_SAFE_INTEGER);
const keySchema=z.object({orderId:id,offerId:id,revision}).strict();
const confirmSchema=keySchema.extend({digest:z.string().regex(/^[0-9a-f]{64}$/),explicitlyConfirmed:z.literal(true)}).strict();
export type DistantGrantKey=z.infer<typeof keySchema>;
export const distantGrantDigest=(t:DistantOfferTerms,c:DistantCompensation)=>sha256(JSON.stringify([t,c]));
export type DistantGrantCompensationSource=(q:Queryable,t:DistantOfferTerms)=>Promise<DistantCompensation|null>;
const unavailable=()=>conflict('distant_unavailable','Предложение недоступно или изменилось');
const noSession=()=>new HttpError(401,'unauthorized','Войдите снова');

function parseKey(raw:unknown){
  const k=keySchema.safeParse(raw);if(!k.success)throw bad('validation');return k.data;
}
export function parseDistantBearer(header:unknown){
  if(typeof header!=='string')throw noSession();
  const match=/^Bearer ([A-Za-z0-9_-]{43})$/.exec(header);
  if(!match)throw noSession();
  return match[1];
}
interface Actor {id:string;bearer:string}
interface LiveActor {roles:string[]}
interface LockedOrder {id:string;client_id:string;performer_id:string|null;status:string;service:string;is_sos:boolean}

/** Narrow performer preview: do not send customer ID, phone, address,
 * pricing snapshot ID, or any unrelated order/financial information. */
export function projectDistantGrant(t:DistantOfferTerms,c:DistantCompensation|null){
  return {orderId:t.orderId,offerId:t.offerId,revision:t.revision,service:t.service,
    callOutTotalKopecks:t.callOutTotalKopecks,currency:t.currency,
    arrivalFrom:t.arrivalFrom,arrivalTo:t.arrivalTo,expiresAt:t.expiresAt,
    roadEtaMinutes:t.roadEtaMinutes,
    compensation:c?{grossCallOutKopecks:c.grossCallOutKopecks,performerCommissionKopecks:c.performerCommissionKopecks,
      performerNetCallOutKopecks:c.performerNetCallOutKopecks}:null,digest:c?distantGrantDigest(t,c):null};
}
export class SosDistantPerformerGrant {
  constructor(private readonly db:Db,private readonly store:SosDistantOfferStore,
    private readonly enabled:(q:Queryable)=>Promise<boolean>,
    private readonly compensation:DistantGrantCompensationSource=async()=>null){}
  private async tx<T>(fn:(q:Queryable)=>Promise<T>){
    if(this.db.driver!=='pg')throw unavailable();return this.db.tx(fn);
  }
  private async lockOrder(q:Queryable,key:DistantGrantKey){
    const row=await q.one<LockedOrder>(`select id,client_id,performer_id,status,service,is_sos
      from orders where id=$1 for update`,[key.orderId]);
    if(!row)throw unavailable();return row;
  }
  private async live(q:Queryable,actor:Actor){
    if(!id.safeParse(actor.id).success||!/^[A-Za-z0-9_-]{43}$/.test(actor.bearer))throw noSession();
    const row=await q.one<LiveActor>(`select u.roles from sessions s join users u on u.id=s.user_id
      where s.token_hash=$1 and s.user_id=$2 and s.expires_at>clock_timestamp()
        and u.status='active' and u.deleted_at is null for share of s,u`,
      [sha256(actor.bearer),actor.id]);
    if(!row)throw noSession();return row;
  }
  private async grant(q:Queryable,actor:Actor,key:DistantGrantKey,order:LockedOrder){
    const live=await this.live(q,actor);
    if(await this.enabled(q)!==true)throw unavailable();
    if(order.status!=='no_performer'||order.is_sos!==true||order.performer_id!==null||
      !live.roles.includes(performerKindFor(order.service)))throw unavailable();
    const row=await q.one<{terms:unknown}>(`select g.terms from sos_distant_performer_grants g
      where g.order_id=$1 and g.offer_id=$2 and g.revision=$3 and g.performer_id=$4
        and g.revoked_at is null and g.issued_at<=clock_timestamp()
        and not exists(select 1 from sos_distant_performer_grants n
          where n.offer_id=g.offer_id and n.revision>g.revision) for share of g`,
      [key.orderId,key.offerId,key.revision,actor.id]);
    const parsed=parseDistantOfferTerms(row?.terms);
    if(!parsed.success)throw unavailable();
    const t=parsed.data;
    if(t.orderId!==key.orderId||t.offerId!==key.offerId||t.revision!==key.revision||
      t.performerId!==actor.id||t.customerId!==order.client_id||t.service!==order.service)throw unavailable();
    const event=await q.one<{id:string}>(`select id::text as id from order_events where order_id=$1
      and type='no_performer' and id>coalesce((select max(id) from order_events where order_id=$1
      and type in ('retry','performer_dropped')),0) order by id desc limit 1`,[order.id]);
    const clock=await q.one<{now:Date}>('select clock_timestamp() as now');
    if(!event||event.id!==t.searchGeneration||!clock)throw unavailable();
    const now=new Date(clock.now).toISOString();
    if(t.offeredAt>now||t.expiresAt<=now)throw unavailable();
    return t;
  }
  async preview(actor:Actor,raw:unknown){
    const key=parseKey(raw);
    return this.tx(async q=>{
      const t=await this.grant(q,actor,key,await this.lockOrder(q,key));
      const c=await this.compensation(q,t);
      if(!c)throw unavailable();
      return projectDistantGrant(t,c);
    });
  }
  async confirm(actor:Actor,raw:unknown){
    const parsed=confirmSchema.safeParse(raw);
    if(!parsed.success)throw bad('validation','Подтвердите показанные условия');
    const k=parsed.data;
    try{return await this.store.publishConfirmed(k.orderId,actor.id,async q=>{
      // The store already holds this same order lock; re-read canonical row.
      const t=await this.grant(q,actor,k,await this.lockOrder(q,k));
      const c=await this.compensation(q,t);
      if(!c||distantGrantDigest(t,c)!==k.digest)throw unavailable();
      return t;
    });}catch(e){
      if(e instanceof HttpError&&e.status===404)throw unavailable();
      throw e;
    }
  }
  /** Withdrawal remains available after disabling the feature or revoking
   * the performer role. A current authenticated active account may withdraw
   * only its own historical receipt; customer intent is not rewritten. */
  async withdraw(actor:Actor,raw:unknown){
    const key=parseKey(raw);
    return this.tx(async q=>{
      await this.lockOrder(q,key);
      await this.live(q,actor);
      const receipt=await q.one(`select 1 from sos_distant_performer_consents
        where order_id=$1 and offer_id=$2 and revision=$3 and performer_id=$4 for share`,
        [key.orderId,key.offerId,key.revision,actor.id]);
      if(!receipt)throw unavailable();
      const inserted=await q.one(`insert into sos_distant_performer_withdrawals(offer_id,revision,withdrawn_at)
        values ($1,$2,clock_timestamp()) on conflict (offer_id,revision) do nothing returning offer_id`,
        [key.offerId,key.revision]);
      return {kind:'withdrawn' as const,replayed:!inserted};
    });
  }
}
