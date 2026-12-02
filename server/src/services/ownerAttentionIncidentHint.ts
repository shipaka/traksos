import type { Db } from '../db/index.ts';
import type { AttentionSource } from '../domain/ownerAttention.ts';

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const hash = /^[0-9a-f]{64}$/;
const time = (n: unknown): n is number => typeof n === 'number' && Number.isSafeInteger(n) && n >= 0 && n <= 8640000000000000;
type Ref = { source: AttentionSource; id: string; updatedAt: number };
type Policy = {
  enabled: boolean;
  permanentOwnerId: string;
  // Canonical AuthService authentication, including staffRoleAllowed.
  authenticateSession: (sessionHash: string) => Promise<{id:string;status:string;roles:readonly string[]}|null>;
};
type Operation = {
  correlation_id: string; operation_kind: string; outcome: string; disposition: string;
  updated_at: Date; retry_not_before: Date | null; retries_completed: number; observed_at: Date; retry_consumed_at: Date|null;
};
type Hint = { status: 'unavailable' | 'stale' } | {
  status:'current'; source:'manual_intervention'; id:string; updatedAt:number;
  nextStep:'reconcile'|'inspect'|'review_scheduled_retry'|'reconcile_consumed_retry';
  retriesCompleted:number; scheduledNotBefore:number|null;
  // No result from this service constitutes permission to execute a retry.
};
const unavailable = ():Hint => ({status:'unavailable'});
const stale = ():Hint => ({status:'stale'});

export async function readOwnerAttentionIncidentHint(db:Db,policy:Policy|undefined,
  identity:{actorId:string;sessionHash:string},ref:Ref):Promise<Hint> {
  if(db.driver!=='pg'||policy?.enabled!==true||!uuid.test(policy.permanentOwnerId)||
    identity.actorId!==policy.permanentOwnerId||!hash.test(identity.sessionHash)||
    ref.source!=='manual_intervention'||!uuid.test(ref.id)||!time(ref.updatedAt))return unavailable();
  const {actorId,sessionHash}=identity;
  const {id,updatedAt}=ref;
  const authenticated=async()=>{
    const actor=await policy.authenticateSession(sessionHash);
    return actor?.id===actorId&&actor.status==='active'&&actor.roles.includes('admin');
  };
  try {
    if(!await authenticated())return unavailable();
    const result=await db.tx<Hint>(async q=>{
      const live=await q.one<{id:string}>(`select u.id from users u join sessions s on s.user_id=u.id
        where u.id=$1 and s.token_hash=$2 and s.expires_at>clock_timestamp()
          and u.status='active' and u.deleted_at is null and 'admin'=any(u.roles)
          and u.admin_preview_until is null for share of u,s`,[actorId,sessionHash]);
      if(live?.id!==actorId)return unavailable();
      const row=await q.one<Operation>(`select correlation_id::text,operation_kind,outcome,disposition,
        updated_at,retry_not_before,retries_completed,clock_timestamp() as observed_at,
        (to_jsonb(o)->>'retry_ref_consumed_at')::timestamptz as retry_consumed_at
        from incident_operations o where correlation_id=$1
        and outcome in ('failed','unknown')
        and disposition in ('manual_review','reconcile','schedule_retry') for share`,[id]);
      if(!row||row.correlation_id!==id)return stale();
      const revision=row.updated_at?.getTime(), now=row.observed_at?.getTime();
      const scheduled=row.retry_not_before===null?null:row.retry_not_before?.getTime();
      if(!time(revision)||revision!==updatedAt||!time(now)||now<revision||
        !['financial','other'].includes(row.operation_kind)||
        !['failed','unknown'].includes(row.outcome)||
        !['manual_review','reconcile','schedule_retry'].includes(row.disposition)||
        !Number.isInteger(row.retries_completed)||row.retries_completed<0||row.retries_completed>20||
        (row.disposition==='schedule_retry' ?
          !time(scheduled)||scheduled<revision||row.operation_kind!=='other'||row.outcome!=='failed' :
          scheduled!==null))return stale();
      const consumed=row.retry_consumed_at==null?null:row.retry_consumed_at.getTime();
      if(consumed!==null&&(!time(consumed)||consumed>now||consumed<revision))return stale();
      const nextStep=consumed!==null&&row.disposition==='schedule_retry'?'reconcile_consumed_retry':row.operation_kind==='financial'||row.outcome==='unknown'||row.disposition==='reconcile'
        ? 'reconcile' : row.disposition==='schedule_retry' ? 'review_scheduled_retry' : 'inspect';
      return {status:'current',source:'manual_intervention',id,updatedAt:revision,nextStep,
        retriesCompleted:row.retries_completed,scheduledNotBefore:nextStep==='reconcile_consumed_retry'?null:scheduled};
    });
    // Revocation after the SQL read must not knowingly expose the result.
    // This is a read hint, not an atomic authorization for a future action.
    return await authenticated()?result:unavailable();
  } catch {
    return unavailable();
  }
}
