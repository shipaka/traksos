import {createHash} from 'node:crypto';
import type {Db,Queryable} from '../db/index.ts';
import {auditCategories,type AuditSignal} from '../domain/adminAuditSignals.ts';

export interface AuditInboxCandidate {
  ownerId:string; policyRevision:string; fromMs:number;toMs:number;signal:AuditSignal;
}
export interface AuditInboxAuthority {
  // Trusted worker capability: verify live permanent owner, lock the relevant
  // authorization rows, and independently recompute exact approved source evidence.
  // Must preserve authority/evidence until transaction commit, not rely on cached report.
  verifyAndLock(q:Queryable,candidate:AuditInboxCandidate):Promise<boolean>;
}
export type AuditInboxResult='stored'|'unchanged'|'unavailable';
const uuid=(v:unknown):v is string=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const time=(v:unknown):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=0&&v<=8_640_000_000_000_000;
const token=(v:unknown):v is string=>typeof v==='string'&&v.length>0&&v.length<=160&&v.trim()===v&&!/[\u0000-\u001f\u007f]/u.test(v);
function valid(c:AuditInboxCandidate):boolean{
  const s=c?.signal;
  return !!s&&uuid(c.ownerId)&&token(c.policyRevision)&&time(c.fromMs)&&time(c.toMs)&&
    c.toMs>c.fromMs&&c.toMs-c.fromMs<=31*86400000&&c.fromMs%(c.toMs-c.fromMs)===0&&
    uuid(s.actorId)&&auditCategories.includes(s.category)&&
    (s.severity==='warning'||s.severity==='critical')&&Number.isSafeInteger(s.eventCount)&&s.eventCount>=1&&s.eventCount<=20000&&
    time(s.firstAtMs)&&time(s.lastAtMs)&&s.firstAtMs>=c.fromMs&&s.lastAtMs>=s.firstAtMs&&s.lastAtMs<c.toMs&&
    s.dedupKey===JSON.stringify(['admin-audit-v1',c.policyRevision,c.fromMs,c.toMs,s.actorId,s.category]);
}
// No direct push/WS. Existing durable inbox and receipt are committed together.
export async function storeAdminAuditInbox(db:Db,candidate:AuditInboxCandidate,authority:AuditInboxAuthority):Promise<AuditInboxResult>{
  if(db.driver!=='pg'||!valid(candidate))return 'unavailable';
  const c=structuredClone(candidate);
  const digest=createHash('sha256').update(c.signal.dedupKey,'utf8').digest('hex');
  const level=c.signal.severity==='critical'?2:1;
  try{
    return await db.tx(async q=>{
      const clock=await q.one<{now_ms:string}>('select floor(extract(epoch from clock_timestamp())*1000)::bigint::text as now_ms');
      const now=Number(clock?.now_ms);
      if(!time(now)||now<c.toMs)return 'unavailable';
      if(await authority.verifyAndLock(q,structuredClone(c))!==true)return 'unavailable';
      // Atomic INSERT or strictly upward severity update. A critical-first signal
      // suppresses later warnings. Unique key serializes concurrent retries.
      const receipt=await q.one<{level:number}>(
        `insert into admin_audit_inbox_receipts(owner_id,signal_digest,level)
          values ($1,$2,$3)
          on conflict (owner_id,signal_digest) do update set level=excluded.level,updated_at=now()
          where admin_audit_inbox_receipts.level<excluded.level returning level`,
        [c.ownerId,digest,level]);
      if(!receipt)return 'unchanged';
      if(receipt.level!==level)throw new Error('invalid receipt');
      // Deliberately generic even if an old notification remains after role loss.
      // No actor, target, amount, evidence, signal digest or personal data in payload.
      await q.query('insert into notifications(user_id, kind, title, body, data) values ($1,$2,$3,$4,$5)',[
        c.ownerId,'admin_audit_attention','Требуется проверка',
        'Откройте рабочий кабинет для проверки доступных задач.',{}
      ]);
      return 'stored';
    });
  }catch{return 'unavailable';}
}
