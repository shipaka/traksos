import {createHash,randomBytes,scrypt,timingSafeEqual} from 'node:crypto';
import type {Db,Queryable} from '../db/index.ts';
import {consultTariffAuditId} from './consultSpecialtyApprovedTariff.ts';
import type {TariffApprovalReview} from './consultSpecialtyTariffApproval.ts';
import {config} from '../config.ts';

type Decision='approve'|'revoke';
type Binding=Readonly<{actorId:string;sessionHash:string}>;
type Admin=Readonly<{id:string;phone:string;password_hash:string|null}>;
type Options=Readonly<{enabled?:boolean;approvers:readonly string[];ttlSeconds:number}>;
/** Also require a shared persistent global/actor/session admission gate
 * before the password endpoint invokes this service. */
const hash=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const uuid=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(v);
const tokenOK=(v:unknown):v is string=>typeof v==='string'&&/^[A-Za-z0-9_-]{43}$/.test(v)&&Buffer.from(v,'base64url').toString('base64url')===v;
const digest=(v:string)=>createHash('sha256').update(v).digest('hex');
const credential=(v:string)=>digest('traksos:consult-tariff-credential:v1\n'+v);
const grantHash=(v:string)=>digest('traksos:consult-tariff-confirmation:v1\n'+v);
const valid=(r:TariffApprovalReview,d:Decision)=>!!r&&consultTariffAuditId(r.settingsAuditId)&&hash(r.pricingDigest)&&
  (r.lastDecisionId===null||consultTariffAuditId(r.lastDecisionId))&&(d==='approve'||d==='revoke');
/** Mirrors the existing AuthService scrypt encoding without accepting
 * invitation hashes, temporary SMS codes or a bearer as password proof.
 * Keep in sync with canonical auth or extract the shared verifier before mount. */
export async function verifyConsultAdminPassword(password:string,stored:string|null):Promise<boolean>{
  if(typeof password!=='string'||!password.length||password.length>128||typeof stored!=='string')return false;
  const m=/^scrypt:([0-9a-f]{32}):([0-9a-f]{128})$/i.exec(stored);
  if(!m||!stored.startsWith('scrypt:'))return false;
  const actual=await new Promise<Buffer>((resolve,reject)=>scrypt(password,Buffer.from(m[1],'hex'),64,(err,key)=>err?reject(err):resolve(key)));
  return timingSafeEqual(actual,Buffer.from(m[2],'hex'));
}
export class ConsultTariffConfirmation{
  private readonly approvers:Set<string>;
  private readonly enabled:boolean;
  private readonly ttl:number;
  constructor(private db:Db,c:Options){
    this.approvers=new Set(c.approvers);
    this.ttl=c.ttlSeconds;
    this.enabled=c.enabled===true&&db.driver==='pg'&&c.approvers.length>0&&c.approvers.length<=128&&
      c.approvers.every(uuid)&&this.approvers.size===c.approvers.length&&Number.isInteger(this.ttl)&&this.ttl>=15&&this.ttl<=120;
  }
  private allowed(b:Binding){return this.enabled&&!!b&&this.approvers.has(b.actorId)&&hash(b.sessionHash);}
  private async admin(q:Queryable,b:Binding):Promise<Admin|null>{
    const a=await q.one<Admin>("select id,phone,password_hash from users where id=$1 and status='active' and roles=array['admin']::text[] and owner_id is null and admin_preview_until is null and delete_requested_at is null and deleted_at is null for share",[b.actorId]);
    if(!a||a.id!==b.actorId||config.adminPhones.length!==1||!config.adminPhones.includes(a.phone)||
      (config.insurerPrimaryPhone&&a.phone===config.insurerPrimaryPhone)||!await this.session(q,b))return null;
    return a;
  }
  private async session(q:Queryable,b:Binding){
    return (await q.one<{ok:number}>('select 1 as ok from sessions where token_hash=$1 and user_id=$2 and expires_at>clock_timestamp() for share',[b.sessionHash,b.actorId]))?.ok===1;
  }
  /** Password is never persisted or logged. Commit the existing phone
   * attempt counter BEFORE verifying a password, including failed attempts.
   * Do not reset counters on success; canonical login owns its reset policy. */
  async issue(b:Binding,r:TariffApprovalReview,d:Decision,password:string):Promise<string|null>{
    if(!this.allowed(b)||!valid(r,d)||typeof password!=='string'||!password.length||password.length>128)return null;
    const binding={...b},review={...r};
    const phone=await this.db.tx(async q=>{
      const a=await this.admin(q,binding);if(!a)return null;
      const attempt=await q.one<{attempts:number}>(
        `insert into auth_login_attempts(scope,identity,window_start,attempts)
          values('phone',$1,clock_timestamp(),1)
          on conflict (scope,identity) do update
          set window_start=case when auth_login_attempts.window_start <= clock_timestamp()-interval '15 minutes'
               then clock_timestamp() else auth_login_attempts.window_start end,
              attempts=case when auth_login_attempts.window_start <= clock_timestamp()-interval '15 minutes'
               then 1 else auth_login_attempts.attempts+1 end
          where auth_login_attempts.window_start <= clock_timestamp()-interval '15 minutes'
             or auth_login_attempts.attempts < 10
          returning attempts`,[a.phone]);
      return attempt&&Number.isInteger(attempt.attempts)&&attempt.attempts>=1&&attempt.attempts<=10?a.phone:null;
    });
    if(!phone)return null;
    return this.db.tx(async q=>{
      const a=await this.admin(q,binding);
      if(!a||a.phone!==phone||!a.password_hash||!await verifyConsultAdminPassword(password,a.password_hash))return null;
      if(!await this.session(q,binding))return null;
      const token=randomBytes(32).toString('base64url');
      if(digest(token)===binding.sessionHash)throw new Error('consult_confirmation_token_collision');
      const h=grantHash(token);
      // One outstanding grant per admin. New password confirmation replaces
      // any earlier grant, even from a different session.
      const saved=await q.one<{grant_hash:string}>(
        `insert into consult_tariff_confirmations(actor_id,session_hash,grant_hash,credential_digest,settings_audit_id,pricing_digest,last_decision_id,decision,issued_at,expires_at)
          values($1,$2,$3,$4,$5,$6,$7,$8,clock_timestamp(),clock_timestamp()+$9::integer*interval '1 second')
          on conflict(actor_id) do update set session_hash=excluded.session_hash,grant_hash=excluded.grant_hash,
            credential_digest=excluded.credential_digest,settings_audit_id=excluded.settings_audit_id,pricing_digest=excluded.pricing_digest,
            last_decision_id=excluded.last_decision_id,decision=excluded.decision,issued_at=excluded.issued_at,expires_at=excluded.expires_at
          returning grant_hash`,
        [binding.actorId,binding.sessionHash,h,credential(a.password_hash),review.settingsAuditId,review.pricingDigest,review.lastDecisionId,d,this.ttl]);
      if(saved?.grant_hash!==h||!await this.session(q,binding))throw new Error('consult_confirmation_issue_invalid');
      return token;
    });
  }
  /** Atomic exact one-use DELETE. For production decision writes call this
   * with the same transaction as the tariff audit append, after taking the
   * canonical pricing lock. Do not mount S's split transaction until replaced.
   * A rollback must not be interpreted by the client as permission to retry. */
  async consumeInTransaction(q:Queryable,b:Binding,r:TariffApprovalReview,d:Decision,token:string):Promise<boolean>{
    if(!this.allowed(b)||!valid(r,d)||!tokenOK(token)||digest(token)===b.sessionHash)return false;
    const a=await this.admin(q,b);if(!a?.password_hash)return false;
    const h=grantHash(token);
    const removed=await q.one<{grant_hash:string}>(
      `delete from consult_tariff_confirmations where actor_id=$1 and session_hash=$2 and grant_hash=$3 and credential_digest=$4
        and settings_audit_id=$5::bigint and pricing_digest=$6 and last_decision_id is not distinct from $7::bigint and decision=$8
        and issued_at<=clock_timestamp() and expires_at>clock_timestamp() returning grant_hash`,
      [b.actorId,b.sessionHash,h,credential(a.password_hash),r.settingsAuditId,r.pricingDigest,r.lastDecisionId,d]);
    if(!removed)return false;
    if(removed.grant_hash!==h||!await this.session(q,b))throw new Error('consult_confirmation_consume_invalid');
    return true;
  }
  /** Standalone candidate for unit testing only. Atomic decision integration
   * must instead use consumeInTransaction. */
  async consume(b:Binding,r:TariffApprovalReview,d:Decision,token:string):Promise<boolean>{
    if(!this.allowed(b)||!valid(r,d)||!tokenOK(token))return false;
    const a={...b},review={...r};
    return this.db.tx(q=>this.consumeInTransaction(q,a,review,d,token));
  }
}
