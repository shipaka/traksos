// P11-19 T5: passive owner-only presentation boundary; never an ACL.
export const auditViewCategories=['role_change','financial_adjustment','sensitive_settings'] as const;
type Category=typeof auditViewCategories[number];
type Counts=Record<Category,{warning:number;critical:number}>;
export type AuditCardScope={ownerCapability:string;sessionGeneration:string;requestGeneration:number;fromMs:number;toMs:number};
export type AuditCardEnvelope={scope:AuditCardScope;startedAtMs:number;receivedAtMs:number;payload:unknown};
export type AuditCardView={status:'hidden'|'unavailable'}|{status:'available';fromMs:number;toMs:number;counts:Counts;unattributedEvents:number};
export const AUDIT_CARD_MAX_AGE_MS=30000;
const hidden=():AuditCardView=>({status:'hidden'});
const unavailable=():AuditCardView=>({status:'unavailable'});
const token=(v:unknown):v is string=>typeof v==='string'&&v.length>0&&v.length<=160&&v.trim()===v&&!/[\u0000-\u001f\u007f]/.test(v);
const time=(v:unknown):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=0&&v<=8640000000000000;
const count=(v:unknown):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=0&&v<=20000;
function record(v:unknown,keys:readonly string[]):v is Record<string,unknown>{
  return !!v&&typeof v==='object'&&!Array.isArray(v)&&Object.getPrototypeOf(v)===Object.prototype&&
    Object.keys(v).length===keys.length&&keys.every(k=>Object.prototype.hasOwnProperty.call(v,k));
}
function scope(s:AuditCardScope|null|undefined):s is AuditCardScope{
  return !!s&&token(s.ownerCapability)&&token(s.sessionGeneration)&&time(s.requestGeneration)&&time(s.fromMs)&&time(s.toMs)&&
    s.toMs>s.fromMs&&s.toMs-s.fromMs<=31*86400000&&s.fromMs%(s.toMs-s.fromMs)===0;
}
function same(a:AuditCardScope,b:AuditCardScope){
  return a.ownerCapability===b.ownerCapability&&a.sessionGeneration===b.sessionGeneration&&a.requestGeneration===b.requestGeneration&&
    a.fromMs===b.fromMs&&a.toMs===b.toMs;
}
export function adminAuditSignalView(current:AuditCardScope|null,envelope:AuditCardEnvelope|null,nowMs:number,
  foreground:boolean,connected:boolean):AuditCardView{
  if(foreground!==true||connected!==true||!scope(current)||!time(nowMs))return hidden();
  if(!envelope||!scope(envelope.scope)||!same(current,envelope.scope))return unavailable();
  const {startedAtMs,receivedAtMs,payload:p}=envelope;
  if(!time(startedAtMs)||!time(receivedAtMs)||startedAtMs>receivedAtMs||receivedAtMs>nowMs||
    nowMs-startedAtMs>=AUDIT_CARD_MAX_AGE_MS)return unavailable();
  if(!record(p,['status','coverage','fromMs','toMs','counts','unattributedEvents'])||
    p.status!=='available'||p.coverage!=='mapped_actions_only'||p.fromMs!==current.fromMs||p.toMs!==current.toMs||
    !count(p.unattributedEvents)||!record(p.counts,auditViewCategories))return unavailable();
  const counts={} as Counts;let total=p.unattributedEvents;
  for(const k of auditViewCategories){
    const c=p.counts[k];
    if(!record(c,['warning','critical'])||!count(c.warning)||!count(c.critical))return unavailable();
    total+=c.warning+c.critical;
    counts[k]={warning:c.warning,critical:c.critical};
  }
  if(total>20000)return unavailable();
  return {status:'available',fromMs:current.fromMs,toMs:current.toMs,counts,unattributedEvents:p.unattributedEvents};
}
