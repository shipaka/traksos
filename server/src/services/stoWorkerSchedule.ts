import type {Db,Queryable} from '../db/index.ts';
import {bad,conflict,forbidden,HttpError} from '../http/router.ts';
import {moscowDay,parseShiftCommand,scheduleCoverage,shiftDayStart,validShiftDay,type ShiftCommand,type ShiftDay} from '../domain/stoWorkerSchedule.ts';
import type {StoWorkAuthority} from './stoWorkAssignmentStore.ts';
import type {WorkScope,WorkerAuthority} from '../domain/stoWorkAssignments.ts';
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const dayMs=86400000;
const ms=(v:Date)=>{if(!(v instanceof Date)||!Number.isFinite(v.getTime()))throw unavailable();return v.getTime();};
const unavailable=()=>new HttpError(503,'sto_schedule_unavailable','График сотрудника недоступен');
const args=(s:WorkScope)=>[s.organizationId,s.centerId,s.periodId];
const scoped='organization_id=$1 and center_id=$2 and legal_period_id=$3';
type Row={id:string;day:string;revision:number;state:ShiftDay['state'];intervals:ShiftDay['intervals'];worker_id:string;membership_id:string;exact?:boolean};
const view=(r:Row)=>({...validShiftDay({day:r.day,state:r.state,intervals:r.intervals}),revision:r.revision});
export async function readWorkerSchedule(q:Queryable,s:WorkScope,workerId:string,membershipId:string,fromDay:string,untilDay:string){
  const rows=await q.query<Row>(`select distinct on(local_day) id,local_day::text as day,revision,state,intervals,worker_id,membership_id
    from sto_worker_schedule_revisions where ${scoped} and worker_id=$4 and membership_id=$5
    and local_day between $6::date and $7::date order by local_day,revision desc limit 33`,[...args(s),workerId,membershipId,fromDay,untilDay]);
  if(rows.length>32)throw unavailable();
  return rows.map(view);
}
/** Called only under canonical center and worker authority locks. */
export async function requireScheduledWorker(q:Queryable,s:WorkScope,worker:WorkerAuthority,from:string,until:string){
  const a=Date.parse(from),b=Date.parse(until);
  const days=await readWorkerSchedule(q,s,worker.workerId,worker.membershipId,moscowDay(a),moscowDay(b-1));
  const result=scheduleCoverage(days,a,b);
  if(result!=='covered')throw conflict(result==='unknown'?'worker_schedule_unknown':'worker_outside_shift',
    result==='unknown'?'График работника не задан на весь интервал':'Назначение выходит за рабочий график');
}
export class StoWorkerSchedule{
  constructor(private db:Db,private authority:StoWorkAuthority){}
  async change(actor:string,input:unknown){
    let c:ShiftCommand;try{c=parseShiftCommand(input);}catch{throw bad('validation','Проверьте график');}
    if(this.db.driver!=='pg')throw unavailable();
    if(!uuid.test(actor))throw forbidden();
    return this.db.tx(async q=>{
      const g=await this.authority.lockManager(q,actor,c);
      if(!g||g.actorId!==actor||g.organizationId!==c.organizationId||g.centerId!==c.centerId||g.periodId!==c.periodId||!uuid.test(g.centerOwnerId))throw forbidden();
      const center=await q.one('select id from service_centers where id=$1 and owner_id=$2 for update',[c.centerId,g.centerOwnerId]);
      const user=await q.one(`select id from users where id=$1 and status='active' and deleted_at is null and delete_requested_at is null and admin_preview_until is null for share`,[actor]);
      const w=await this.authority.lockWorker(q,c,c.workerId);
      if(!center||!user||!w||w.organizationId!==c.organizationId||w.centerId!==c.centerId||w.periodId!==c.periodId||
        w.workerId!==c.workerId||!uuid.test(w.membershipId))throw forbidden();
      if(w.membershipId!==c.expectedMembershipId)throw conflict('worker_membership_changed');
      const account=await q.one(`select id from users where id=$1 and status='active' and deleted_at is null and delete_requested_at is null and admin_preview_until is null for share`,[c.workerId]);
      const clock=await q.one<{at:Date}>('select clock_timestamp() as at');
      if(!clock||!account)throw forbidden();
      const now=ms(clock.at),legalEnd=g.legalUntil===null?Infinity:ms(g.legalUntil),workerEnd=w.until===null?Infinity:ms(w.until);
      if(ms(g.legalFrom)>now||now>=legalEnd||ms(w.from)>now||now>=workerEnd)throw forbidden();
      const day=shiftDayStart(c.day),end=day+dayMs;
      const previous=await q.one<Row>(`select id,local_day::text as day,revision,state,intervals,worker_id,membership_id,
        (worker_id=$6 and membership_id=$7 and local_day=$8::date and revision=$9 and state=$10 and intervals=$11::jsonb) as exact
        from sto_worker_schedule_revisions where ${scoped} and created_by=$4 and request_id=$5`,
        [...args(c),actor,c.requestId,c.workerId,w.membershipId,c.day,c.expectedRevision+1,c.state,JSON.stringify(c.intervals)]);
      if(previous){if(!previous.exact)throw conflict('request_reused');return {workerId:c.workerId,...view(previous),replayed:true};}
      if(c.day<moscowDay(now)||day>shiftDayStart(moscowDay(now+31*dayMs))||day>=Math.min(legalEnd,workerEnd))throw conflict('invalid_schedule_day');
      for(const i of c.intervals)if(day+i.fromMinute*60000<Math.max(ms(g.legalFrom),ms(w.from))||
        day+i.untilMinute*60000>Math.min(legalEnd,workerEnd))throw conflict('schedule_outside_membership');
      const current=(await readWorkerSchedule(q,c,c.workerId,w.membershipId,c.day,c.day))[0];
      if((current?.revision??0)!==c.expectedRevision)throw conflict('schedule_revision_conflict');
      // Do not change any elapsed portion of today's published planning day.
      if(day<now&&current){
        const clip=(d:ShiftDay)=>d.intervals.flatMap(i=>day+i.fromMinute*60000<now?
          [[i.fromMinute,Math.min(i.untilMinute,(now-day)/60000)]]:[]);
        if(JSON.stringify(clip(current))!==JSON.stringify(clip(c)))throw conflict('elapsed_schedule_changed');
      }
      const active=await q.query<{starts_at:Date;ends_at:Date}>(`select starts_at,ends_at from sto_work_assignments
        where ${scoped} and worker_id=$4 and cancelled_at is null and starts_at<$5 and ends_at>$6 order by id limit 501 for update`,
        [...args(c),c.workerId,new Date(end),new Date(Math.max(day,now))]);
      if(active.length>500)throw unavailable();
      for(const a of active){
        const from=Math.max(day,now,ms(a.starts_at)),until=Math.min(end,ms(a.ends_at));
        if(from<until&&scheduleCoverage([c],from,until)!=='covered')throw conflict('schedule_has_assignments','Сначала перенесите или отмените конфликтующие назначения');
      }
      const stamp=await q.one<{at:Date}>('select clock_timestamp() as at');
      if(!stamp||ms(stamp.at)<now||ms(stamp.at)>=Math.min(legalEnd,workerEnd)||moscowDay(ms(stamp.at))>c.day)throw forbidden();
      // Waiting on row locks must not silently turn a future edit into a past edit.
      if(current){
        const elapsed=(d:ShiftDay)=>d.intervals.flatMap(i=>day+i.fromMinute*60000<ms(stamp.at)?
          [[i.fromMinute,Math.min(i.untilMinute,(ms(stamp.at)-day)/60000)]]:[]);
        if(JSON.stringify(elapsed(current))!==JSON.stringify(elapsed(c)))throw conflict('elapsed_schedule_changed');
      }
      const row=await q.one<Row>(`insert into sto_worker_schedule_revisions
        (organization_id,center_id,legal_period_id,worker_id,membership_id,local_day,revision,request_id,created_by,state,intervals)
        values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11::jsonb)
        returning id,local_day::text as day,revision,state,intervals,worker_id,membership_id`,
        [...args(c),c.workerId,w.membershipId,c.day,c.expectedRevision+1,c.requestId,actor,c.state,JSON.stringify(c.intervals)]);
      if(!row)throw unavailable();
      return {workerId:c.workerId,...view(row),replayed:false};
    });
  }
}
