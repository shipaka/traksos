import type {Db,Queryable} from '../db/index.ts';
import type {ConsultTariffConfirmation} from './consultTariffConfirmation.ts';
import {createHash} from 'node:crypto';
import {consultPricingDigest,consultTariffAuditId,consultTariffApprovalConfig,consultSpecialtyPrices,type ConsultTariffApprovalConfig} from './consultSpecialtyApprovedTariff.ts';

export type TariffApprovalReview=Readonly<{settingsAuditId:string;pricingDigest:string;lastDecisionId:string|null}>;
type Decision='approve'|'revoke';
export type TariffAdminReview=Readonly<{kind:'review';review:TariffApprovalReview;
  status:'unapproved'|'recorded'|'stale'|'revoked';prices:ReadonlyArray<Readonly<{specialty:string;total:number}>>;
  canApprove:boolean;canRevoke:boolean}>;
type Auth=Readonly<{actorId:string;sessionHash:string}>;
type Result=Readonly<{kind:'recorded';decision:Decision;revision:string}>|{kind:'unavailable'};
type AuditHead={id:string;action:string;data:unknown};
const unavailable=():Result=>({kind:'unavailable'});
const hash=(x:unknown):x is string=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const record=(x:unknown):x is Record<string,unknown>=>x!==null&&typeof x==='object'&&!Array.isArray(x);
const validReview=(r:unknown):r is TariffApprovalReview=>record(r)&&Object.keys(r).length===3&&
  Object.hasOwn(r,'settingsAuditId')&&Object.hasOwn(r,'pricingDigest')&&Object.hasOwn(r,'lastDecisionId')&&
  consultTariffAuditId(r.settingsAuditId)&&hash(r.pricingDigest)&&(r.lastDecisionId===null||consultTariffAuditId(r.lastDecisionId));
async function sessionLive(q:Queryable,a:Auth):Promise<boolean>{
  const session=await q.one<{ok:number}>('select 1 as ok from sessions where token_hash=$1 and user_id=$2 and expires_at>clock_timestamp() for share',[a.sessionHash,a.actorId]);
  return session?.ok===1;
}
/** Internal privileged candidate. Auth MUST be server-derived from canonical
 * bearer auth, never request JSON. An explicit reviewed decision is required.
 * Errors after invocation/commit are ambiguous; never auto-replay.
 * Settings values and historical audit rows are never modified here. */
export class ConsultSpecialtyTariffApproval{
  private readonly config:ReturnType<typeof consultTariffApprovalConfig>;
  constructor(private db:Db,c:ConsultTariffApprovalConfig,private enabled=false,private confirmation?:Pick<ConsultTariffConfirmation,'consumeInTransaction'>){this.config=consultTariffApprovalConfig(c);}
  /** Read only. Status 'recorded' means a matching audit decision exists,
   * not that the tariff is purchasable, deployed or that payment is enabled. */
  async read(auth:Auth):Promise<TariffAdminReview|null>{
    const config=this.config;
    if(!this.enabled||this.db.driver!=='pg'||!config||!auth||!config.approvers.has(auth.actorId)||!hash(auth.sessionHash))return null;
    const a={...auth};
    return this.db.tx(async q=>{
      await q.query('select pg_advisory_xact_lock(hashtext($1))',['traksos-settings:pricing']);
      const stored=await q.one<{value:unknown}>("select value from settings where key='pricing' for share");
      const digest=consultPricingDigest(stored?.value);
      if(!digest)return null;
      const update=await q.one<{id:string}>("select id::text from audit_log where action='settings.update' and target='pricing' order by id desc limit 1 for share");
      if(!update||!consultTariffAuditId(update.id))return null;
      const head=await q.one<AuditHead>("select id::text,action,data from audit_log where action in ('consult.tariff.approved','consult.tariff.revoked') and target='pricing' order by id desc limit 1 for share");
      if(head&&(!consultTariffAuditId(head.id)||!['consult.tariff.approved','consult.tariff.revoked'].includes(head.action)))return null;
      const user=await q.one<{id:string}>("select id from users where id=$1 and status='active' and roles=array['admin']::text[] and owner_id is null and admin_preview_until is null and delete_requested_at is null and deleted_at is null for share",[a.actorId]);
      if(user?.id!==a.actorId||!await sessionLive(q,a))return null;
      const prices=consultSpecialtyPrices(stored?.value,config.registry);
      const matching=head?.action==='consult.tariff.approved'&&BigInt(head.id)>BigInt(update.id)&&
        record(head.data)&&head.data.settingsAuditId===update.id&&head.data.pricingDigest===digest;
      const status:TariffAdminReview['status']=!head?'unapproved':head.action==='consult.tariff.revoked'?'revoked':matching?'recorded':'stale';
      return {kind:'review',review:{settingsAuditId:update.id,pricingDigest:digest,lastDecisionId:head?.id??null},status,
        prices:prices?Object.entries(prices).sort(([a],[b])=>a<b?-1:a>b?1:0).map(([specialty,total])=>({specialty,total})):[],
        canApprove:!!prices&&!matching,canRevoke:head?.action==='consult.tariff.approved'};
    });
  }
  /** No boolean-only or split consume path. The grant is redeemed after
   * canonical locks and review checks, in the same transaction as the audit. */
  async decide(auth:Auth,review:TariffApprovalReview,decision:Decision,confirmation:string):Promise<Result>{
    const config=this.config;
    if(!this.enabled||this.db.driver!=='pg'||!config||!auth||!config.approvers.has(auth.actorId)||!hash(auth.sessionHash)||
       !validReview(review)||typeof this.confirmation?.consumeInTransaction!=='function'||typeof confirmation!=='string'||
       !/^[A-Za-z0-9_-]{43}$/.test(confirmation)||Buffer.from(confirmation,'base64url').toString('base64url')!==confirmation||
       createHash('sha256').update(confirmation).digest('hex')===auth.sessionHash||
       (decision!=='approve'&&decision!=='revoke'))return unavailable();
    const a={...auth},r={...review},consumer=this.confirmation;
    return this.db.tx<Result>(async q=>{
      // All settings and decision writers MUST use the same pricing lock.
      // Keep lock order compatible with P: settings -> audit -> admin -> session.
      await q.query('select pg_advisory_xact_lock(hashtext($1))',['traksos-settings:pricing']);
      const stored=await q.one<{value:unknown}>("select value from settings where key='pricing' for share");
      if(!stored||consultPricingDigest(stored.value)!==r.pricingDigest)return unavailable();
      const update=await q.one<{id:string}>("select id::text from audit_log where action='settings.update' and target='pricing' order by id desc limit 1 for share");
      if(!update||!consultTariffAuditId(update.id)||update.id!==r.settingsAuditId)return unavailable();
      const head=await q.one<AuditHead>("select id::text,action,data from audit_log where action in ('consult.tariff.approved','consult.tariff.revoked') and target='pricing' order by id desc limit 1 for share");
      if(head&&(!consultTariffAuditId(head.id)||!['consult.tariff.approved','consult.tariff.revoked'].includes(head.action)))return unavailable();
      if((head?.id??null)!==r.lastDecisionId)return unavailable();
      if(decision==='approve'){
        if(!consultSpecialtyPrices(stored.value,config.registry))return unavailable();
        // Do not generate a fresh revision for an identical current approval.
        if(head?.action==='consult.tariff.approved'&&BigInt(head.id)>BigInt(update.id)&&
          record(head.data)&&head.data.settingsAuditId===update.id&&head.data.pricingDigest===r.pricingDigest)return unavailable();
      }else if(head?.action!=='consult.tariff.approved')return unavailable();
      // Revocation still works if pricing changed or was disabled after approval.
      const user=await q.one<{id:string}>("select id from users where id=$1 and status='active' and roles=array['admin']::text[] and owner_id is null and admin_preview_until is null and delete_requested_at is null and deleted_at is null for share",[a.actorId]);
      if(user?.id!==a.actorId||!await sessionLive(q,a))return unavailable();
      if(await consumer.consumeInTransaction(q,Object.freeze({...a}),Object.freeze({...r}),decision,confirmation)!==true)return unavailable();
      // Any failure AFTER successful redemption must throw, rolling back
      // both the grant deletion and the audit append. No fallback writer.
      const action=decision==='approve'?'consult.tariff.approved':'consult.tariff.revoked';
      const event=await q.one<{id:string}>('insert into audit_log(actor_id,action,target,data) values($1,$2,$3,$4) returning id::text',
        [a.actorId,action,'pricing',{settingsAuditId:r.settingsAuditId,pricingDigest:r.pricingDigest}]);
      if(!event||!consultTariffAuditId(event.id)||BigInt(event.id)<=BigInt(update.id)||
        (head&&BigInt(event.id)<=BigInt(head.id)))throw new Error('consult_tariff_audit_insert_invalid');
      if(!await sessionLive(q,a))throw new Error('consult_tariff_approval_session_changed');
      return {kind:'recorded',decision,revision:'consult-audit:'+event.id};
    });
  }
}
