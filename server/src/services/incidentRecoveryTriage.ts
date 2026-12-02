import type {Db,Queryable} from '../db/index.ts';
import {config} from '../config.ts';

const ACTION='owner.incident.recovery_assignment.v1';
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const eventId=/^[1-9][0-9]{0,18}$/;
const time=(n:unknown):n is number=>typeof n==='number'&&Number.isSafeInteger(n)&&n>=0&&n<=253402300799999;
type Ref={correlationId:string;attemptEventId:string;consumedAtMs:number};
type Identity={actorId:string;sessionHash:string};
type Input={requestId:string;expectedAssignmentId:string|null;assigneeId:string|null};
type Policy={enabled:boolean;reviewWithinMs:number;permanentOwnerId:string;allowedAssigneeIds:readonly string[];
  authorizeLocked:(q:Queryable,identity:Identity,ref:Ref,mode:'read'|'assign')=>Promise<boolean>};
type Operation={correlation_id:string;component:string;operation_kind:string;source_key:string|null;
  outcome:string;disposition:string;retries_completed:number;retry_ref_attempt_id:string;
  retry_ref_consumed_at:Date;retry_ref_reserved_at:Date};
type Assignment={id:string;actor_id:string;data:unknown};
type Data=Input&{attemptEventId:string;consumedAtMs:number;dueAtMs:number};
type View={status:'current';correlationId:string;attemptEventId:string;consumedAtMs:number;
  assignmentId:string|null;recordedAssigneeId:string|null;effectiveAssigneeId:string|null;
  dueAtMs:number;overdue:boolean;routing:'assigned'|'admin_queue';nextStep:'reconcile_only'};
type Result=View|{status:'unavailable'|'stale'|'conflict'|'uncertain'};
export const validIncidentRecoveryTriage=(db:Db,p:Policy|undefined,i:Identity,r:Ref):p is Policy=>!config.sandboxInstance&&db.driver==='pg'&&
  p?.enabled===true&&typeof p.authorizeLocked==='function'&&uuid.test(p.permanentOwnerId)&&
  Array.isArray(p.allowedAssigneeIds)&&p.allowedAssigneeIds.length<=100&&
  p.allowedAssigneeIds.every(id=>typeof id==='string'&&uuid.test(id))&&
  new Set(p.allowedAssigneeIds).size===p.allowedAssigneeIds.length&&i.actorId===p.permanentOwnerId&&/^[a-f0-9]{64}$/.test(i.sessionHash)&&
  uuid.test(r.correlationId)&&uuid.test(r.attemptEventId)&&r.correlationId!==r.attemptEventId&&time(r.consumedAtMs)&&
  Number.isSafeInteger(p.reviewWithinMs)&&p.reviewWithinMs>=60000&&p.reviewWithinMs<=7*86400000;
function decode(a:Assignment,ref:Ref):Data|null{
  const d=a.data as Data|null;
  if(!eventId.test(a.id)||!uuid.test(a.actor_id)||!d||typeof d!=='object'||
    d.attemptEventId!==ref.attemptEventId||d.consumedAtMs!==ref.consumedAtMs||
    !uuid.test(d.requestId)||(d.expectedAssignmentId!==null&&!eventId.test(d.expectedAssignmentId))||
    (d.assigneeId!==null&&!uuid.test(d.assigneeId))||!time(d.dueAtMs)||d.dueAtMs<=ref.consumedAtMs)return null;
  return d;
}
async function activeAdmin(q:Queryable,id:string){
  return (await q.one<{id:string}>(`select id::text from users where id=$1
    and status='active' and deleted_at is null and delete_requested_at is null
    and owner_id is null and roles=array['admin']::text[] and admin_preview_until is null for share`,[id]))?.id===id;
}
async function access(q:Queryable,p:Policy,i:Identity,r:Ref,write:boolean){
  await q.query("select set_config('statement_timeout','5000ms',true),set_config('lock_timeout','5000ms',true)");
  if((await q.one<{primary:boolean}>('select not pg_is_in_recovery() as primary'))?.primary!==true)return 'unavailable';
  if((await q.one<{acquired:boolean}>('select pg_try_advisory_xact_lock($1::int,$2::int) as acquired',[1414679379,13]))?.acquired!==true)return 'unavailable';
  const o=await q.one<Operation>(`select correlation_id::text,component,operation_kind,source_key,
    outcome,disposition,retries_completed,retry_ref_attempt_id::text,retry_ref_consumed_at,retry_ref_reserved_at
    from incident_operations where correlation_id=$1 for ${write?'update':'share'}`,[r.correlationId]);
  if(!await activeAdmin(q,i.actorId)||(await p.authorizeLocked(q,{...i},{...r},write?'assign':'read'))!==true)return 'unavailable';
  const reserved=o?.retry_ref_reserved_at?.getTime();
  if(!o||o.correlation_id!==r.correlationId||o.component!=='worker'||o.operation_kind!=='other'||
    o.source_key!=='diagnostics_cleanup'||o.retry_ref_attempt_id!==r.attemptEventId||
    o.retry_ref_consumed_at?.getTime()!==r.consumedAtMs||!time(reserved)||reserved>r.consumedAtMs||
    o.outcome!=='failed'||o.disposition!=='schedule_retry'||o.retries_completed!==0)return 'stale';
  return 'ok';
}
const latest=(q:Queryable,r:Ref)=>q.one<Assignment>(`select id::text,actor_id::text,data
  from audit_log where action=$1 and target=$2 order by id desc limit 1`,[ACTION,r.correlationId]);
async function view(q:Queryable,p:Policy,r:Ref,a:Assignment|null):Promise<Result>{
  const d=a?decode(a,r):null;
  if(a&&!d)return {status:'unavailable'};
  const due=d?.dueAtMs??r.consumedAtMs+p.reviewWithinMs;
  const effective=d?.assigneeId&&p.allowedAssigneeIds.includes(d.assigneeId)&&await activeAdmin(q,d.assigneeId)?d.assigneeId:null;
  const clock=await q.one<{at:Date}>('select clock_timestamp() as at');
  const now=clock?.at?.getTime();
  if(!time(now)||now<r.consumedAtMs||!time(due))return {status:'unavailable'};
  return {status:'current',...r,assignmentId:a?.id??null,recordedAssigneeId:d?.assigneeId??null,
    effectiveAssigneeId:effective,dueAtMs:due,overdue:now>due,routing:effective?'assigned':'admin_queue',nextStep:'reconcile_only'};
}
export type IncidentRecoveryTriagePolicy=Policy;
export type IncidentRecoveryTriageIdentity=Identity;
export type IncidentRecoveryTriageRef=Ref;
export type IncidentRecoveryTriageView=View;

// Internal transaction helper: caller must validate db/policy/identity with
// validIncidentRecoveryTriage and use the exact same transaction connection.
// Exclusive mode requires assignment authority and serializes notice writers.
export async function readIncidentRecoveryTriageLocked(q:Queryable,p:Policy,i:Identity,r:Ref,exclusive:boolean):Promise<Result>{
  const gate=await access(q,p,i,r,exclusive);
  if(gate!=='ok')return {status:gate as 'unavailable'|'stale'};
  return view(q,p,r,await latest(q,r));
}

export async function readIncidentRecoveryTriage(db:Db,p:Policy|undefined,i:Identity,r:Ref):Promise<Result>{
  if(!validIncidentRecoveryTriage(db,p,i,r))return {status:'unavailable'};
  const ref={correlationId:r.correlationId,attemptEventId:r.attemptEventId,consumedAtMs:r.consumedAtMs};
  const identity={actorId:i.actorId,sessionHash:i.sessionHash};
  try{return await db.tx<Result>(q=>readIncidentRecoveryTriageLocked(q,p,identity,ref,false));}
  catch{return {status:'unavailable'};}
}
/** Coordination only. Never resolves the incident, grants execution or
 * changes the original schedule/consumption. All audit writers must lock
 * the canonical incident row. No session secret is stored in audit_log. */
export async function assignIncidentRecoveryTriage(db:Db,p:Policy|undefined,i:Identity,r:Ref,input:Input):Promise<Result>{
  if(!validIncidentRecoveryTriage(db,p,i,r)||!uuid.test(input.requestId)||
    (input.expectedAssignmentId!==null&&!eventId.test(input.expectedAssignmentId))||
    (input.assigneeId!==null&&!uuid.test(input.assigneeId)))return {status:'unavailable'};
  const ref={correlationId:r.correlationId,attemptEventId:r.attemptEventId,consumedAtMs:r.consumedAtMs};
  const identity={actorId:i.actorId,sessionHash:i.sessionHash};
  const intent={requestId:input.requestId,expectedAssignmentId:input.expectedAssignmentId,assigneeId:input.assigneeId};
  try{return await db.tx<Result>(async q=>{
    const gate=await access(q,p,identity,ref,true);
    if(gate!=='ok')return {status:gate as 'unavailable'|'stale'};
    const last=await latest(q,ref),d=last?decode(last,ref):null;
    if(last&&!d)return {status:'unavailable'};
    const previous=await q.one<Assignment>(`select id::text,actor_id::text,data from audit_log
      where action=$1 and target=$2 and data->>'requestId'=$3 order by id desc limit 1`,
      [ACTION,ref.correlationId,intent.requestId]);
    if(previous){
      const old=decode(previous,ref);
      if(!old||previous.actor_id!==identity.actorId||old.assigneeId!==intent.assigneeId||
        old.expectedAssignmentId!==intent.expectedAssignmentId)return {status:'conflict'};
      // Re-read current routing rather than reviving a superseded assignment.
      return view(q,p,ref,last);
    }
    if((last?.id??null)!==intent.expectedAssignmentId||(d?.assigneeId??null)===intent.assigneeId)
      return {status:'conflict'};
    if(intent.assigneeId!==null&&(!p.allowedAssigneeIds.includes(intent.assigneeId)||!await activeAdmin(q,intent.assigneeId)))return {status:'conflict'};
    const due=d?.dueAtMs??ref.consumedAtMs+p.reviewWithinMs;
    const clock=await q.one<{at:Date}>('select clock_timestamp() as at');
    const now=clock?.at?.getTime();
    if(!time(now)||now<ref.consumedAtMs||!time(due))return {status:'unavailable'};
    const data:Data={...intent,attemptEventId:ref.attemptEventId,consumedAtMs:ref.consumedAtMs,dueAtMs:due};
    const saved=await q.one<Assignment>(`insert into audit_log(actor_id,action,target,data)
      values($1,$2,$3,$4) returning id::text,actor_id::text,data`,[identity.actorId,ACTION,ref.correlationId,data]);
    const confirmed=saved?decode(saved,ref):null;
    if(!saved||saved.actor_id!==identity.actorId||!confirmed||confirmed.requestId!==data.requestId||
      confirmed.expectedAssignmentId!==data.expectedAssignmentId||confirmed.assigneeId!==data.assigneeId||confirmed.dueAtMs!==data.dueAtMs)throw Error('incident_triage_audit_conflict');
    const result=await view(q,p,ref,saved);
    if(result.status!=='current')throw Error('incident_triage_readback_failed');
    return result;
  });}catch{return {status:'uncertain'};}
}
