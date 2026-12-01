import {config} from '../config.ts';
import {randomUUID} from 'node:crypto';
import type {Db,Queryable} from '../db/index.ts';
import {validateStaffRoster,type StaffRoster} from '../domain/ownerDisputeStaffLoad.ts';
import {readStaffLoadInTransaction} from './ownerDisputeStaffLoadRead.ts';
import {bad,conflict,forbidden,notFound,type AuthUser} from '../http/router.ts';

const ACTION='owner.dispute.assignment.v1';
// Dedicated two-int PostgreSQL transaction advisory lock, shared by every
// cooperating assignment writer. Always acquired before user/case row locks.
async function lockAssignmentWriters(q:Queryable){
  await q.query('select pg_advisory_xact_lock(338,20261130)');
}
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const eventId=/^[1-9][0-9]{0,18}$/;
const generationId=/^(0|[1-9][0-9]{0,18})$/;
export type AssignmentInput={requestId:string;generation:string;expectedLastAssignmentId:string|null;assigneeId:string|null};
type AssignmentRow={id:string;actorId:string|null;createdAt:Date;requestId:string;generation:string;expectedLastAssignmentId:string|null;assigneeId:string|null;mode:string|null};
const columns=`id::text as id,actor_id::text as "actorId",created_at as "createdAt",
  data->>'requestId' as "requestId",data->>'generation' as generation,
  data->>'expectedLastAssignmentId' as "expectedLastAssignmentId",data->>'assigneeId' as "assigneeId",data->>'mode' as mode`;
const where='from audit_log where action=$1 and target=$2';
function guard(db:Db,actor:AuthUser,caseId:string){
  if(actor.status!=='active'||!actor.roles.includes('admin'))throw forbidden();
  if(db.driver!=='pg')throw bad('unsupported_driver','Назначение доступно только в PostgreSQL');
  if(!uuid.test(caseId))throw bad('invalid_case_id','Некорректный ID дела');
}
async function permanentAdmin(q:Queryable,actor:AuthUser,protectedStaff=false){
  if(protectedStaff&&(config.sandboxInstance||config.adminPhones.length!==1))throw forbidden();
  if(!await q.one("select id from users where id=$1 and status='active' and deleted_at is null and 'admin'=any(roles) and admin_preview_until is null"+
    (protectedStaff?" and delete_requested_at is null and owner_id is null and roles=array['admin']::text[] and phone=any($2::text[])":"")+" for share",
    protectedStaff?[actor.id,config.adminPhones]:[actor.id]))
    throw forbidden();
}
async function eligible(q:Queryable,id:string,protectedStaff=false){
  return !!await q.one("select id from users where id=$1 and status='active' and deleted_at is null and roles && array['admin','moderator']::text[] and admin_preview_until is null"+
    (protectedStaff?" and delete_requested_at is null and owner_id is null and ((roles=array['admin']::text[] and phone=any($2::text[])) or (roles=array['moderator']::text[] and phone=any($3::text[])))":"")+" for share",
    protectedStaff?[id,config.adminPhones.length===1?config.adminPhones:[],config.moderatorPhones]:[id]);
}
async function readCase(q:Queryable,caseId:string,write:boolean){
  // Same row lock as ModerationService.decide/reopen; assignments never alter
  // the source case. Source generation changes on an existing reopen event.
  const row=await q.one<{status:'open'|'resolved'}>(
    "select status from mod_cases where id=$1 and kind='dispute' for "+(write?'update':'share'),[caseId]);
  if(!row)throw notFound('Спор не найден');
  const g=await q.one<{id:string}>("select id::text as id from audit_log where action='mod.reopen' and target=$1 order by id desc limit 1",[caseId]);
  return {status:row.status,generation:g?.id??'0'};
}
async function latest(q:Queryable,caseId:string,generation:string){
  return q.one<AssignmentRow>('select '+columns+' '+where+" and data->>'generation'=$3 order by id desc limit 1",[ACTION,caseId,generation]);
}
function project(r:AssignmentRow){
  return {id:r.id,actorId:r.actorId,createdAt:r.createdAt,requestId:r.requestId,generation:r.generation,assigneeId:r.assigneeId};
}
function validate(v:AssignmentInput){
  if(!uuid.test(v.requestId)||!generationId.test(v.generation)||
    (v.expectedLastAssignmentId!==null&&!eventId.test(v.expectedLastAssignmentId))||
    (v.assigneeId!==null&&!uuid.test(v.assigneeId)))
    throw bad('invalid_assignment','Некорректное назначение');
}
export async function readDisputeAssignment(db:Db,actor:AuthUser,caseId:string){
  guard(db,actor,caseId);
  return db.tx(async q=>{
    await permanentAdmin(q,actor);
    const c=await readCase(q,caseId,false);
    const last=await latest(q,caseId,c.generation);
    const history=await q.query<AssignmentRow>('select '+columns+' '+where+' order by id desc limit 101',[ACTION,caseId]);
    const effectiveAssigneeId=c.status==='open'&&last?.assigneeId&&await eligible(q,last.assigneeId)?last.assigneeId:null;
    return {caseId,...c,latestAssignmentId:last?.id??null,
      recordedAssigneeId:last?.assigneeId??null,effectiveAssigneeId,
      routing:c.status==='resolved'?'source_resolved':effectiveAssigneeId?'assigned':'admin_queue',
      history:history.slice(0,100).map(project),historyTruncated:history.length>100};
  });
}

/** Assignment is coordination metadata only. It never grants a role,
 * creates financial authority, closes a source case or sends a notification. */
export async function setDisputeAssignment(db:Db,actor:AuthUser,caseId:string,input:AssignmentInput){
  guard(db,actor,caseId);validate(input);
  return db.tx(async q=>{
    await lockAssignmentWriters(q);
    await permanentAdmin(q,actor);
    const c=await readCase(q,caseId,true);
    const previous=await q.one<AssignmentRow>('select '+columns+' '+where+" and data->>'requestId'=$3 order by id desc limit 1",[ACTION,caseId,input.requestId]);
    if(previous){
      if(previous.actorId!==actor.id||previous.generation!==input.generation||previous.assigneeId!==input.assigneeId||
        previous.expectedLastAssignmentId!==input.expectedLastAssignmentId)
        throw conflict('assignment_request_conflict','Ключ назначения уже использован для другого запроса');
      return {caseId,assignment:project(previous),replayed:true};
    }
    if(c.status!=='open'||c.generation!==input.generation)
      throw conflict('assignment_source_changed','Состояние спора изменилось. Обновите карточку.');
    const last=await latest(q,caseId,c.generation);
    if((last?.id??null)!==input.expectedLastAssignmentId)
      throw conflict('assignment_changed','Ответственный изменился. Обновите карточку.');
    if(input.assigneeId!==null&&!await eligible(q,input.assigneeId))
      throw conflict('assignment_ineligible','Сотрудник недоступен или не имеет действующего доступа к спорам');
    if((last?.assigneeId??null)===input.assigneeId)
      throw conflict('assignment_unchanged','Назначение не изменилось');
    const saved=await q.one<{id:string;createdAt:Date}>(
      'insert into audit_log(actor_id,action,target,data) values($1,$2,$3,$4) returning id::text as id,created_at as "createdAt"',
      [actor.id,ACTION,caseId,input]);
    if(!saved)throw Error('Missing assignment audit receipt');
    return {caseId,assignment:project({...saved,actorId:actor.id,...input,mode:null}),replayed:false};
  });
}

export type AutoAssignmentPolicy={enabled:boolean;roster:StaffRoster;protectedStaff?:boolean};
/** Trusted internal operation with an explicit authenticated administrator.
 * No HTTP input or scheduler supplies a synthetic actor. Never overwrites a
 * prior manual or automatic assignment, including an explicit return to queue.
 * Capacity limits only automatic writes, not the existing manual override.
 */
export async function autoAssignDispute(db:Db,actor:AuthUser,caseId:string,policy?:AutoAssignmentPolicy,expectedGeneration?:string){
  if(policy?.enabled!==true)return {status:'disabled' as const};
  guard(db,actor,caseId);
  const roster=validateStaffRoster(structuredClone(policy.roster));
  const protectedStaff=policy.protectedStaff===true;
  if((protectedStaff&&expectedGeneration===undefined)||(expectedGeneration!==undefined&&!generationId.test(expectedGeneration)))
    throw bad('invalid_assignment_generation');
  return db.tx(async q=>{
    await lockAssignmentWriters(q);
    await permanentAdmin(q,actor,protectedStaff);
    const c=await readCase(q,caseId,true);
    if(c.status!=='open')return {status:'source_resolved' as const};
    if(expectedGeneration!==undefined&&c.generation!==expectedGeneration)return {status:'assignment_changed' as const};
    if(await latest(q,caseId,c.generation))return {status:'already_routed' as const};
    // Keep configured staff eligibility stable through the reservation. Role
    // writers outside this transaction must still respect their own ACLs.
    await q.query('select id from users where id=any($1::uuid[]) order by id for share',[roster.staff.map(s=>s.staffId)]);
    const current=await readStaffLoadInTransaction(q,roster,protectedStaff);
    if(current.coverage==='partial')return {status:'load_unavailable' as const};
    const assigneeId=current.recommendedStaffId;
    if(!assigneeId)return {status:'admin_queue' as const};
    const clock=await q.one<{now:Date}>('select clock_timestamp() as now');
    const now=clock?new Date(clock.now).getTime():NaN;
    const candidate=current.items.find(r=>r.staffId===assigneeId);
    // Expired shift observations must not result in a new assignment.
    if(!Number.isSafeInteger(now)||now<current.asOf||!candidate||candidate.shiftEndAt===null||now>=candidate.shiftEndAt)
      return {status:'load_unavailable' as const};
    if(!await eligible(q,assigneeId,protectedStaff))return {status:'load_unavailable' as const};
    const input:AssignmentInput={requestId:randomUUID(),generation:c.generation,expectedLastAssignmentId:null,assigneeId};
    const saved=await q.one<{id:string;createdAt:Date}>(
      'insert into audit_log(actor_id,action,target,data) values($1,$2,$3,$4) returning id::text as id,created_at as "createdAt"',
      [actor.id,ACTION,caseId,{...input,mode:'automatic',rosterVersion:roster.version}]);
    if(!saved)throw Error('Missing automatic assignment receipt');
    return {status:'assigned' as const,assignment:project({...saved,actorId:actor.id,...input,mode:'automatic'})};
  });
}

export type ShiftHandoffPolicy={enabled:boolean;roster:StaffRoster;protectedStaff?:boolean};
export type ShiftHandoffInput={generation:string;expectedLastAssignmentId:string};
/** An explicit, separate opt-in for existing automatic assignments. Only the
 * last current-generation event determines whether a case may move; any
 * manual assignment or manual return takes precedence. No source resolution.
 * An automatic fallback is deliberately sticky until an administrator acts.
 */
export async function handoffDisputeShift(db:Db,actor:AuthUser,caseId:string,input:ShiftHandoffInput,policy?:ShiftHandoffPolicy){
  if(policy?.enabled!==true)return {status:'disabled' as const};
  guard(db,actor,caseId);
  if(!generationId.test(input.generation)||!eventId.test(input.expectedLastAssignmentId))
    throw bad('invalid_handoff','Некорректная версия назначения');
  const expected={...input};
  const roster=validateStaffRoster(structuredClone(policy.roster));
  const protectedStaff=policy.protectedStaff===true;
  return db.tx(async q=>{
    await lockAssignmentWriters(q);
    await permanentAdmin(q,actor,protectedStaff);
    const c=await readCase(q,caseId,true);
    if(c.status!=='open')return {status:'source_resolved' as const};
    const last=await latest(q,caseId,c.generation);
    if(c.generation!==expected.generation||last?.id!==expected.expectedLastAssignmentId)
      return {status:'assignment_changed' as const};
    if(!last||!last.assigneeId||!['automatic','automatic_handoff'].includes(last.mode??''))
      return {status:'manual_or_fallback' as const};
    // Lock both the outgoing user and the configured roster. An unlisted
    // but still eligible outgoing user is unknown, not proved off shift.
    const ids=[...new Set([...roster.staff.map(s=>s.staffId),last.assigneeId])].sort();
    await q.query('select id from users where id=any($1::uuid[]) order by id for share',[ids]);
    const outgoingEligible=await eligible(q,last.assigneeId,protectedStaff);
    const current=await readStaffLoadInTransaction(q,roster,protectedStaff);
    if(current.coverage==='partial')return {status:'load_unavailable' as const};
    const outgoing=current.items.find(r=>r.staffId===last.assigneeId);
    if(outgoingEligible&&!outgoing)return {status:'load_unavailable' as const};
    if(outgoingEligible&&outgoing?.status!=='off_shift')return {status:'keep_current' as const};
    const reason=outgoingEligible?'shift_ended':'assignee_ineligible';
    const assigneeId=current.recommendedStaffId;
    if(assigneeId===last.assigneeId)return {status:'load_unavailable' as const};
    const clock=await q.one<{now:Date}>('select clock_timestamp() as now');
    const now=clock?new Date(clock.now).getTime():NaN;
    if(!Number.isSafeInteger(now)||now<current.asOf)return {status:'load_unavailable' as const};
    if(outgoingEligible&&roster.staff.find(s=>s.staffId===last.assigneeId)?.shifts.some(s=>s.startAt<=now&&now<s.endAt))
      return {status:'keep_current' as const};
    if(assigneeId){
      const candidate=current.items.find(r=>r.staffId===assigneeId);
      if(!candidate||candidate.shiftEndAt===null||now>=candidate.shiftEndAt||!await eligible(q,assigneeId,protectedStaff))
        return {status:'load_unavailable' as const};
    }
    const change:AssignmentInput={requestId:randomUUID(),generation:c.generation,expectedLastAssignmentId:last.id,assigneeId};
    const mode=assigneeId?'automatic_handoff':'automatic_fallback';
    const saved=await q.one<{id:string;createdAt:Date}>(
      'insert into audit_log(actor_id,action,target,data) values($1,$2,$3,$4) returning id::text as id,created_at as "createdAt"',
      [actor.id,ACTION,caseId,{...change,mode,reason,rosterVersion:roster.version,previousAssigneeId:last.assigneeId}]);
    if(!saved)throw Error('Missing shift handoff receipt');
    return {status:assigneeId?'transferred' as const:'admin_queue' as const,assignment:project({...saved,actorId:actor.id,...change,mode})};
  });
}

/** Owner-facing action snapshot. An observation does not reserve a place or
 * authorize a write; the canonical writer rechecks generation and event. */
export async function readDisputeRoutingState(db:Db,actor:AuthUser,caseId:string){
  guard(db,actor,caseId);
  return db.tx(async q=>{
    await permanentAdmin(q,actor,true);
    const c=await readCase(q,caseId,false),last=await latest(q,caseId,c.generation);
    const action=c.status!=='open'?'none':!last?'first':
      last.assigneeId&&['automatic','automatic_handoff'].includes(last.mode??'')?'handoff':'none';
    return {caseId,generation:c.generation,latestAssignmentId:last?.id??null,
      action,sourceStatus:c.status,assignmentMode:!last?'none':
        last.mode==='automatic'||last.mode==='automatic_handoff'||last.mode==='automatic_fallback'?last.mode:'manual'};
  });
}
