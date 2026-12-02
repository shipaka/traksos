import {decodePendingConsent,type PendingConsent,type PendingConsultJournal,type ReceiptScope,type ConsentFlowDeps,ConsultSpecialtyConsentFlow} from './consultSpecialtyConsentFlow.ts';

export const PENDING_RESERVE_PATH='/api/consult/specialty/pending/reserve';
export const PENDING_READ_PATH='/api/consult/specialty/pending/read';
type Transport=(path:string,body:unknown)=>Promise<unknown>;
type JournalDeps=Pick<ConsentFlowDeps,'currentReceiptScope'|'sessionMarker'|'active'> & {post:Transport};
const record=(x:unknown):x is Record<string,unknown>=>x!==null&&typeof x==='object'&&!Array.isArray(x);
const exact=(b:Record<string,unknown>,keys:string[])=>Object.keys(b).length===keys.length&&keys.every(k=>Object.hasOwn(b,k));
const same=(a:ReceiptScope|null,b:ReceiptScope)=>!!a&&a.actorId===b.actorId&&a.clientId===b.clientId;
const revision=(x:unknown):x is string=>typeof x==='string'&&!!x.trim()&&x.length<=128;

/** Server-owned persistence only; never cache proof or credentials locally.
 * Caller must use the canonical authenticated, non-retrying POST transport.
 * Parent session marker must change on every login/logout/authority invalidation,
 * even when a user signs back in to the same account. */
export class HttpPendingConsultJournal implements PendingConsultJournal{
  constructor(private deps:JournalDeps,private enabled=false){}
  async reserve(p:PendingConsent,termsRevision:string):Promise<boolean>{
    const d=this.deps;
    if(!this.enabled||!revision(termsRevision)||!p||!p.scope)return false;
    const scope=Object.freeze({...p.scope}),session=d.sessionMarker();
    const proof=decodePendingConsent(p,scope);
    const live=()=>d.active()&&!!session&&d.sessionMarker()===session&&same(d.currentReceiptScope(),scope);
    if(!proof||!live())return false;
    const result=await d.post(PENDING_RESERVE_PATH,Object.freeze({...proof.body,termsRevision}));
    // Every non-positive response AFTER invocation is ambiguous. Throw rather
    // than returning false (which is reserved for definite local non-invocation).
    if(!live()||!record(result)||!exact(result,['kind'])||result.kind!=='reserved')
      throw new Error('consult_pending_reservation_unknown');
    return true;
  }
  async read(scope:ReceiptScope):Promise<PendingConsent|null>{
    const d=this.deps;
    if(!this.enabled||!scope)return null;
    const stable=Object.freeze({...scope}),session=d.sessionMarker();
    const live=()=>d.active()&&!!session&&d.sessionMarker()===session&&same(d.currentReceiptScope(),stable);
    if(!live())return null;
    const result=await d.post(PENDING_READ_PATH,{});
    if(!live()||!record(result)||!exact(result,['kind','proof'])||result.kind!=='pending')return null;
    return decodePendingConsent(result.proof,stable);
  }
}
/** Candidate root composition: retain one flow at the authenticated root.
 * The same parent authority and POST transport fence both journal and consent.
 * No auto-mount or activation; production capability must be granted separately. */
export function createHttpConsultConsentFlow(deps:Omit<ConsentFlowDeps,'journal'|'post'>&{post:Transport},enabled=false){
  return new ConsultSpecialtyConsentFlow({...deps,journal:new HttpPendingConsultJournal(deps,enabled)},enabled);
}
