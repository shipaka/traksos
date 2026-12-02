import type {Db,Queryable} from '../db/index.ts';
import type {InviteHintScope} from './nextWorkExistingInviteHint.ts';
import type {InviteHintResidualPolicy} from './nextWorkInviteEligibility.ts';

export interface InviteConsentActor {readonly performerId:string;readonly sessionHash:string}
export interface InviteConsentIntent {
  readonly enabled:boolean;
  readonly expectedRevision:number;
  readonly termsVersion:string;
}
export interface InviteConsentPolicy {readonly enabled:boolean;readonly termsVersion:string}
export interface InviteConsentAuthority {
  /** Canonical live account/session authority, including deletion, staff and sandbox
   * restrictions. Verify explicit authenticated self-service intent, not profile defaults.
   * Same transaction; read-only; no external side effects. */
  permitsChange(q:Queryable,actor:InviteConsentActor,intent:InviteConsentIntent):Promise<boolean>;
}
export type InviteConsentResult={kind:'unknown'}|{kind:'conflict'}|
  {kind:'saved';enabled:boolean;revision:number;termsVersion:string};
type Stored={enabled:boolean;revision:string|number;terms_version:string};
const unknown=():InviteConsentResult=>({kind:'unknown'});
const uuid=(x:unknown):x is string=>typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(x);
const version=(x:unknown):x is string=>typeof x==='string'&&/^[a-zA-Z0-9._-]{1,64}$/.test(x);
const validActor=(a:InviteConsentActor)=>uuid(a.performerId)&&typeof a.sessionHash==='string'&&/^[0-9a-f]{64}$/.test(a.sessionHash);
function revision(x:unknown):number{
  if(typeof x!=='number'&&(typeof x!=='string'||!/^\d{1,16}$/.test(x)))return NaN;
  const n=Number(x);return Number.isSafeInteger(n)&&n>=0?n:NaN;
}
async function live(q:Queryable,a:InviteConsentActor):Promise<boolean>{
  const r=await q.one<{ok:boolean}>(`
    select true as ok from sessions s join users u on u.id=s.user_id
    where s.token_hash=$1 and s.user_id=$2 and s.expires_at>clock_timestamp()
      and u.status='active' and 'master'=any(u.roles) and u.admin_preview_until is null`,
    [a.sessionHash,a.performerId]);
  return r?.ok===true;
}
async function stored(q:Queryable,a:InviteConsentActor):Promise<Stored|null>{
  return q.one<Stored>('select enabled,revision,terms_version from next_work_invite_consent where performer_id=$1',[a.performerId]);
}
function validStored(s:Stored):boolean{
  return typeof s.enabled==='boolean'&&revision(s.revision)>0&&version(s.terms_version);
}

/** Candidate only, no route or active migration. Missing row means no opt-in.
 * Account-wide setting, versioned intent, no consent for push/marketing.
 * Any ambiguous write outcome requires fresh authenticated read, never blind retry. */
export class NextWorkInviteConsent {
  constructor(private readonly db:Db,private readonly authority:InviteConsentAuthority,
    private readonly policy:InviteConsentPolicy){}
  async change(actor:InviteConsentActor,intent:InviteConsentIntent):Promise<InviteConsentResult>{
    const a=Object.freeze({...actor}),i=Object.freeze({...intent}),p={...this.policy};
    if(this.db.driver!=='pg'||!validActor(a)||!version(p.termsVersion)||
      typeof i.enabled!=='boolean'||(i.enabled&&p.enabled!==true)||
      i.termsVersion!==p.termsVersion||typeof i.expectedRevision!=='number'||
      !Number.isSafeInteger(i.expectedRevision)||i.expectedRevision<0||
      i.expectedRevision>=Number.MAX_SAFE_INTEGER)return unknown();
    try{
      return await this.db.tx(async q=>{
        // Serialize first insert and later edits; deletion/erasure must use same lock.
        await q.query('select pg_advisory_xact_lock(hashtext($1))',['next-work-invite-consent:v1:'+a.performerId]);
        if(!await live(q,a)||await this.authority.permitsChange(q,a,i)!==true)return unknown();
        const old=await stored(q,a);
        if(old&&!validStored(old))return unknown();
        if((old?revision(old.revision):0)!==i.expectedRevision)return {kind:'conflict'};
        if(!await live(q,a)||this.policy.termsVersion!==p.termsVersion||
          (i.enabled&&this.policy.enabled!==true))return unknown();
        const next=i.expectedRevision+1;
        const result=await q.one<Stored>(`
          insert into next_work_invite_consent(performer_id,enabled,revision,terms_version,updated_at)
          values($1,$2,$3,$4,clock_timestamp())
          on conflict(performer_id) do update set enabled=excluded.enabled,
            revision=excluded.revision,terms_version=excluded.terms_version,updated_at=excluded.updated_at
          where next_work_invite_consent.revision=$5
          returning enabled,revision,terms_version`,[a.performerId,i.enabled,next,i.termsVersion,i.expectedRevision]);
        if(!result||!validStored(result)||revision(result.revision)!==next||
          result.enabled!==i.enabled||result.terms_version!==i.termsVersion||!await live(q,a)||
          this.policy.termsVersion!==p.termsVersion||(i.enabled&&this.policy.enabled!==true))
          throw new Error('consent write not verified');
        return {kind:'saved',enabled:i.enabled,revision:next,termsVersion:i.termsVersion};
      });
    }catch{return unknown();}
  }
}

/** T12 residual composition: actual remaining order/account/region policy
 * is mandatory. The consent row is not a permission to take an order. */
export class NextWorkInviteConsentGate implements InviteHintResidualPolicy {
  constructor(private readonly policy:InviteConsentPolicy,private readonly residual:InviteHintResidualPolicy){}
  async permits(q:Queryable,scope:InviteHintScope,dispatchId:string,orderId:string):Promise<boolean>{
    const p={...this.policy},a=Object.freeze({...scope});
    if(p.enabled!==true||!version(p.termsVersion)||!validActor(a)||!uuid(a.completedOrderId)||
      !uuid(dispatchId)||!uuid(orderId)||a.completedOrderId===orderId)return false;
    try{
      if(!await live(q,a))return false;
      const before=await stored(q,a);
      if(!before||!validStored(before)||before.enabled!==true||before.terms_version!==p.termsVersion)return false;
      const rev=revision(before.revision);
      if(await this.residual.permits(q,a,dispatchId,orderId)!==true)return false;
      const after=await stored(q,a);
      return !!after&&validStored(after)&&after.enabled===true&&revision(after.revision)===rev&&
        after.terms_version===p.termsVersion&&this.policy.enabled===true&&
        this.policy.termsVersion===p.termsVersion&&await live(q,a);
    }catch{return false;}
  }
}

export type InviteConsentReadResult={kind:'unknown'}|{
  kind:'current';enabled:boolean;effective:boolean;revision:number;
  termsVersion:string;acceptedTermsVersion:string|null;canEnable:boolean;
};
export interface InviteConsentReadAuthority{
  permitsRead(q:Queryable,actor:InviteConsentActor):Promise<boolean>;
}
/** Current state only, not a receipt for any particular ambiguous write. */
export class NextWorkInviteConsentRead {
  constructor(private readonly db:Db,private readonly authority:InviteConsentReadAuthority,
    private readonly policy:InviteConsentPolicy){}
  async read(actor:InviteConsentActor):Promise<InviteConsentReadResult>{
    const a=Object.freeze({...actor}),p={...this.policy};
    if(this.db.driver!=='pg'||!validActor(a)||!version(p.termsVersion))return {kind:'unknown'};
    try{
      return await this.db.tx(async q=>{
        await q.query('select pg_advisory_xact_lock(hashtext($1))',['next-work-invite-consent:v1:'+a.performerId]);
        if(!await live(q,a)||await this.authority.permitsRead(q,a)!==true)return {kind:'unknown'};
        const row=await stored(q,a);
        if(row&&!validStored(row))return {kind:'unknown'};
        if(!await live(q,a)||this.policy.termsVersion!==p.termsVersion||
          this.policy.enabled!==p.enabled)return {kind:'unknown'};
        const enabled=row?.enabled===true,canEnable=p.enabled===true;
        return {kind:'current',enabled,effective:enabled&&canEnable&&row?.terms_version===p.termsVersion,
          revision:row?revision(row.revision):0,termsVersion:p.termsVersion,
          acceptedTermsVersion:row?.terms_version??null,canEnable};
      });
    }catch{return {kind:'unknown'};}
  }
}
