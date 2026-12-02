import {createHash} from 'node:crypto';
import type {Db,Queryable} from '../db/index.ts';
import {auditCategories,summarizeAdminAuditSignals,type AuditObservation} from '../domain/adminAuditSignals.ts';
import type {OwnerScope,Capability} from '../http/adminAuditSignalRoutes.ts';
import type {AuditOwnerSession,AuditWindow,AdminAuditAuthority} from './adminAuditSnapshot.ts';

export interface ProtectedAuditOwnerPolicy{
  enabled:boolean;sandbox:boolean;ownerId:string;
  adminPhones:readonly string[];moderatorPhones:readonly string[];
  // A protected, durable revision which rotates on every authority change,
  // including revocation and restoration. Not supplied by an HTTP client.
  epoch:string;window:AuditWindow;
}
export interface AuditOwnerAuthorityPorts{
  readPolicy(q:Queryable):Promise<ProtectedAuditOwnerPolicy|null>;
  verifyEvidence(q:Queryable,window:AuditWindow,rows:readonly AuditObservation[]):Promise<'complete'|'partial'|'unavailable'>;
}
const uuid=(v:unknown):v is string=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const token=(v:unknown):v is string=>typeof v==='string'&&v.length>0&&v.length<=160&&v.trim()===v&&!/[\u0000-\u001f\u007f]/.test(v);
const time=(v:unknown):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=0&&v<=8640000000000000;
const phone=(v:unknown):v is string=>typeof v==='string'&&/^\+[1-9][0-9]{7,14}$/.test(v);
const validIdentity=(id:AuditOwnerSession)=>!!id&&uuid(id.ownerId)&&typeof id.sessionHash==='string'&&/^[0-9a-f]{64}$/.test(id.sessionHash);
function semanticWindow(w:AuditWindow):string{
  return JSON.stringify([w.fromMs,w.toMs,w.policy.revision,w.policy.windowMs,
    ...auditCategories.map(k=>[k,w.policy.thresholds[k].warning,w.policy.thresholds[k].critical])]);
}
function sameScope(a:OwnerScope,b:OwnerScope){
  return a.ownerId===b.ownerId&&a.sessionHash===b.sessionHash&&a.authorityEpoch===b.authorityEpoch&&
    a.fromMs===b.fromMs&&a.toMs===b.toMs&&a.policyRevision===b.policyRevision;
}
type Selection={scope:OwnerScope;window:AuditWindow};

/** No new user registry. All live user/session checks query canonical tables.
 * Deployment must supply a protected independent policy source and evidence verifier.
 */
export function createAdminAuditOwnerAuthority(db:Db,ports:AuditOwnerAuthorityPorts){
  async function inspect(q:Queryable,id:AuditOwnerSession):Promise<Selection|null>{
    if(db.driver!=='pg'||!validIdentity(id))return null;
    try{
      const input=await ports.readPolicy(q);
      if(!input||input.enabled!==true||input.sandbox!==false||input.ownerId!==id.ownerId||
        !uuid(input.ownerId)||!token(input.epoch)||!Array.isArray(input.adminPhones)||input.adminPhones.length!==1||
        !phone(input.adminPhones[0])||!Array.isArray(input.moderatorPhones)||
        input.moderatorPhones.includes(input.adminPhones[0])||!input.window)return null;
      const p=structuredClone(input),w=p.window;
      if(summarizeAdminAuditSignals({...w,coverage:'complete',observations:[]}).status!=='complete')return null;
      // Use DB clock and canonical bearer hash; never accept an admin preview,
      // expired session, inactive user, moderator or phone-only ownership.
      const row=await q.one<{id:string;now_ms:string}>(`
        select u.id::text as id,
          floor(extract(epoch from clock_timestamp())*1000)::bigint::text as now_ms
        from sessions s join users u on u.id=s.user_id
        where s.token_hash=$1 and u.id=$2::uuid and u.phone=$3
          and s.expires_at>clock_timestamp() and u.status='active'
          and u.admin_preview_until is null and 'admin'=any(u.roles)
          and not ('moderator'=any(u.roles))`,[id.sessionHash,id.ownerId,p.adminPhones[0]]);
      if(!row||row.id!==id.ownerId||typeof row.now_ms!=='string'||!/^(0|[1-9][0-9]{0,15})$/.test(row.now_ms))return null;
      const now=Number(row.now_ms);
      if(!time(now)||w.toMs>now)return null;
      // Bind actual policy semantics even if a revision is accidentally reused.
      const epoch=createHash('sha256').update(JSON.stringify(['audit-owner-authority-v1',p.epoch,p.ownerId,p.adminPhones[0],semanticWindow(w)])).digest('hex');
      return {scope:{...id,authorityEpoch:epoch,fromMs:w.fromMs,toMs:w.toMs,policyRevision:w.policy.revision},window:w};
    }catch{return null;}
  }
  async function fresh(id:AuditOwnerSession):Promise<Selection|null>{
    if(db.driver!=='pg'||!validIdentity(id))return null;
    try{return await db.tx(async q=>{
      await q.query('set transaction isolation level repeatable read read only');
      await q.query("set local statement_timeout = '2000ms'");
      await q.query("set local lock_timeout = '500ms'");
      return inspect(q,id);
    });}catch{return null;}
  }
  async function resolve(id:AuditOwnerSession):Promise<Capability|null>{
    const selected=await fresh(id);
    if(!selected)return null;
    const pinned={...selected.scope},window=structuredClone(selected.window);
    const sameWindow=(w:AuditWindow)=>semanticWindow(w)===semanticWindow(window);
    async function check(q:Queryable,who:AuditOwnerSession,w?:AuditWindow){
      try{
        const s=await inspect(q,who);
        return !!s&&sameScope(s.scope,pinned)&&sameWindow(s.window)&&(!w||sameWindow(w));
      }catch{return false;}
    }
    const authority:AdminAuditAuthority={
      authorize:check,
      selectClosedWindow:async(q,who)=>await check(q,who)?structuredClone(window):null,
      verifyEvidence:async(q,w,rows)=>{
        if(!await check(q,{ownerId:pinned.ownerId,sessionHash:pinned.sessionHash},w))return 'unavailable';
        try{
          const result=await ports.verifyEvidence(q,structuredClone(w),structuredClone(rows));
          return result==='complete'||result==='partial'?result:'unavailable';
        }catch{return 'unavailable';}
      }
    };
    return {scope:{...pinned},authority};
  }
  async function stillAuthorized(scope:OwnerScope):Promise<boolean>{
    const s=await fresh(scope);return !!s&&sameScope(s.scope,scope);
  }
  return {resolve,stillAuthorized};
}
