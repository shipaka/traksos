import {createHash} from 'node:crypto';
import type {Router,Ctx} from './router.ts';
import type {Db} from '../db/index.ts';
import {readAdminAuditSnapshot,type AdminAuditAuthority,type AuditOwnerSession,type AuditWindow} from '../services/adminAuditSnapshot.ts';
import {auditCategories,type AuditCategory,type AuditSignalReport} from '../domain/adminAuditSignals.ts';

export const ADMIN_AUDIT_SIGNAL_PATH='/api/admin/ops/audit-signals';
export type OwnerScope=AuditOwnerSession & {authorityEpoch:string;fromMs:number;toMs:number;policyRevision:string};
export type Capability={scope:OwnerScope;authority:AdminAuditAuthority};
export interface AdminAuditSignalDeps {
  db:Db;
  resolve(identity:AuditOwnerSession):Promise<Capability|null>;
  // Canonical owner-only ACL and durable shared actor/global rate limit.
  consumeReadBudget(scope:OwnerScope):Promise<boolean>;
  stillAuthorized(scope:OwnerScope):Promise<boolean>;
}
type Counts=Record<AuditCategory,{warning:number;critical:number}>;
export type OwnerAuditSummary={status:'not_available'}|{
  status:'available';coverage:'mapped_actions_only';fromMs:number;toMs:number;counts:Counts;unattributedEvents:number
};
const hidden=():OwnerAuditSummary=>({status:'not_available'});
const token=(v:unknown):v is string=>typeof v==='string'&&v.length>0&&v.length<=160&&v.trim()===v&&!/[\u0000-\u001f\u007f]/.test(v);
const uuid=(v:unknown):v is string=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const time=(v:unknown):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=0&&v<=8_640_000_000_000_000;
const count=(v:unknown):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=0&&v<=20000;
export function auditOwnerIdentity(c:Ctx):AuditOwnerSession|null{
  const header=c.headers.authorization;
  if(!c.user||!uuid(c.user.id)||c.user.status!=='active'||!Array.isArray(c.user.roles)||!c.user.roles.includes('admin')||
    typeof header!=='string'||header.length>1024||!/^Bearer [\x21-\x7e]+$/.test(header)||header.includes(','))return null;
  return {ownerId:c.user.id,sessionHash:createHash('sha256').update(header.slice(7),'utf8').digest('hex')};
}
function matches(w:AuditWindow|undefined,s:OwnerScope):boolean{
  return !!w&&w.fromMs===s.fromMs&&w.toMs===s.toMs&&w.policy?.revision===s.policyRevision;
}
function project(r:AuditSignalReport,s:OwnerScope):OwnerAuditSummary{
  if(r.status!=='complete'||!Array.isArray(r.signals)||r.signals.length>20000||!count(r.unattributedSensitiveEvents))return hidden();
  const counts=Object.fromEntries(auditCategories.map(k=>[k,{warning:0,critical:0}])) as Counts;
  const seen=new Set<string>();
  for(const a of r.signals){
    if(!a||!uuid(a.actorId)||!auditCategories.includes(a.category)||(a.severity!=='warning'&&a.severity!=='critical')||
      !count(a.eventCount)||a.eventCount===0||!time(a.firstAtMs)||!time(a.lastAtMs)||
      a.firstAtMs<s.fromMs||a.lastAtMs<a.firstAtMs||a.lastAtMs>=s.toMs||
      a.dedupKey!==JSON.stringify(['admin-audit-v1',s.policyRevision,s.fromMs,s.toMs,a.actorId,a.category])||
      seen.has(a.dedupKey))return hidden();
    seen.add(a.dedupKey);counts[a.category][a.severity]++;
  }
  return {status:'available',coverage:'mapped_actions_only',fromMs:s.fromMs,toMs:s.toMs,counts,unattributedEvents:r.unattributedSensitiveEvents};
}
// Shared by the legacy unmounted candidate and the grant-bound replacement.
export function checkedAuditScope(id:AuditOwnerSession,cap:Capability|null):OwnerScope|null{
  const s=cap?.scope;
  if(!cap||!s||s.ownerId!==id.ownerId||s.sessionHash!==id.sessionHash||
    !token(s.authorityEpoch)||!token(s.policyRevision)||!time(s.fromMs)||!time(s.toMs)||
    s.toMs<=s.fromMs||s.toMs-s.fromMs>31*86400000||s.fromMs%(s.toMs-s.fromMs)!==0)return null;
  return {...id,authorityEpoch:s.authorityEpoch,policyRevision:s.policyRevision,fromMs:s.fromMs,toMs:s.toMs};
}
export async function readOwnerAuditSummary(deps:AdminAuditSignalDeps,id:AuditOwnerSession,
  check:(scope:OwnerScope)=>boolean=()=>true):Promise<OwnerAuditSummary>{
  try{
    const cap=await deps.resolve({...id}),scope=checkedAuditScope(id,cap);
    if(!cap||!scope||!check({...scope}))return hidden();
    if(await deps.consumeReadBudget({...scope})!==true||await deps.stillAuthorized({...scope})!==true||!check({...scope}))return hidden();
    const pinned:AdminAuditAuthority={
      authorize:async(q,who,w)=>who.ownerId===id.ownerId&&who.sessionHash===id.sessionHash&&
        (!w||matches(w,scope))&&await cap.authority.authorize(q,who,w)===true,
      selectClosedWindow:async(q,who)=>{
        const w=await cap.authority.selectClosedWindow(q,who);
        return w&&matches(w,scope)?structuredClone(w):null;
      },
      verifyEvidence:async(q,w,rows)=>matches(w,scope)?cap.authority.verifyEvidence(q,w,rows):'unavailable'
    };
    const result=project(await readAdminAuditSnapshot(deps.db,id,pinned),scope);
    if(result.status!=='available'||await deps.stillAuthorized({...scope})!==true||!check({...scope}))return hidden();
    return result;
  }catch{return hidden();}
}
export function registerAdminAuditSignalRoutes(router:Router,deps:AdminAuditSignalDeps|null,enabled=false){
  if(enabled!==true||!deps)return;
  router.get(ADMIN_AUDIT_SIGNAL_PATH,['admin'],async(c:Ctx):Promise<OwnerAuditSummary>=>{
    if(c.query.toString()!==''||c.rawBody!=='')return hidden();
    const id=auditOwnerIdentity(c);
    return id?readOwnerAuditSummary(deps,id):hidden();
  });
}
