import {requireScheduledWorker} from './stoWorkerSchedule.ts';
import type {Db,Queryable} from '../db/index.ts';
import {bad,conflict,forbidden,HttpError,notFound} from '../http/router.ts';
import {coversWorkPlan,parseWorkPlan,parseWorkCancel,sameWorkPlan,type WorkScope,type WorkPlan,type WorkerAuthority} from '../domain/stoWorkAssignments.ts';

type ManagerGrant=WorkScope&{actorId:string;centerOwnerId:string;legalFrom:Date;legalUntil:Date|null};
// Must use canonical verified sources and hold membership, legal-period and
// capability locks until commit. Use one agreed lock order with revocation,
// booking lifecycle and resource writers; do not activate without it.
export interface StoWorkAuthority{
  lockManager(q:Queryable,actorId:string,scope:WorkScope):Promise<ManagerGrant|null>;
  lockWorker(q:Queryable,scope:WorkScope,workerId:string):Promise<WorkerAuthority|null>;
}
type AssignmentRow={id:string;organization_id:string;center_id:string;legal_period_id:string;request_id:string;
  booking_id:string;worker_id:string;membership_id:string;kind:WorkPlan['kind'];starts_at:Date;ends_at:Date;
  created_by:string;cancelled_at:Date|null;cancelled_by:string|null;cancel_reason:string|null};
const unavailable=()=>new HttpError(503,'sto_work_unavailable','Управление назначениями недоступно');
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const time=(x:Date)=>x instanceof Date&&Number.isFinite(x.getTime());
const rowPlan=(r:AssignmentRow):WorkPlan=>({organizationId:r.organization_id,centerId:r.center_id,periodId:r.legal_period_id,
  requestId:r.request_id,bookingId:r.booking_id,workerId:r.worker_id,kind:r.kind,from:r.starts_at.toISOString(),until:r.ends_at.toISOString()});
const result=(r:AssignmentRow,replayed:boolean)=>({assignmentId:r.id,plan:rowPlan(r),cancelledAt:r.cancelled_at?.toISOString()??null,replayed});
const planningStatuses=['expected','arrived','diagnostics','in_work','waiting_part','agreeing'];

export class StoWorkAssignmentStore{
  constructor(private db:Db,private authority:StoWorkAuthority){}
  private async manager(q:Queryable,actorId:string,scope:WorkScope){
    if(!uuid.test(actorId))throw forbidden();
    const g=await this.authority.lockManager(q,actorId,scope);
    if(!g||g.actorId!==actorId||g.organizationId!==scope.organizationId||g.centerId!==scope.centerId||
      g.periodId!==scope.periodId||!uuid.test(g.centerOwnerId)||!time(g.legalFrom)||
      (g.legalUntil!==null&&(!time(g.legalUntil)||g.legalUntil<=g.legalFrom)))throw forbidden();
    const center=await q.one<{id:string}>('select id from service_centers where id=$1 and owner_id=$2 for update',[scope.centerId,g.centerOwnerId]);
    const actor=await q.one<{id:string}>(`select id from users where id=$1 and status='active'
      and deleted_at is null and delete_requested_at is null and admin_preview_until is null for share`,[actorId]);
    const clock=await q.one<{at:Date}>('select clock_timestamp() as at');
    if(!clock||!time(clock.at))throw unavailable();
    if(!center||!actor||g.legalFrom>clock.at||(g.legalUntil!==null&&g.legalUntil<=clock.at))throw forbidden();
    return {grant:g,now:clock.at};
  }

  async plan(actorId:string,input:unknown){
    let p:WorkPlan;try{p=parseWorkPlan(input);}catch{throw bad('validation','Проверьте назначение');}
    if(this.db.driver!=='pg')throw unavailable();
    try{return await this.db.tx(async q=>{
      const {grant:g,now}=await this.manager(q,actorId,p);
      const worker=await this.authority.lockWorker(q,p,p.workerId);
      if(!worker||!coversWorkPlan(p,worker))throw forbidden();
      const workerAccount=await q.one<{id:string}>(`select id from users where id=$1 and status='active'
        and deleted_at is null and delete_requested_at is null and admin_preview_until is null for share`,[p.workerId]);
      if(!workerAccount)throw forbidden();
      const booking=await q.one<{id:string;created_at:Date;status:string}>(
        'select id,created_at,status from service_bookings where id=$1 and center_id=$2 for update',[p.bookingId,p.centerId]);
      if(!booking||!time(booking.created_at)||booking.created_at<g.legalFrom||booking.created_at>now)throw notFound();
      const previous=await q.one<AssignmentRow>(`select * from sto_work_assignments
        where organization_id=$1 and center_id=$2 and legal_period_id=$3 and created_by=$4 and request_id=$5 for update`,
        [p.organizationId,p.centerId,p.periodId,actorId,p.requestId]);
      if(previous){
        if(!sameWorkPlan(p,rowPlan(previous))||previous.membership_id!==worker.membershipId)throw conflict('request_reused');
        return result(previous,true);
      }
      if(!planningStatuses.includes(booking.status)||Date.parse(p.from)<now.getTime()||
        Date.parse(p.until)>now.getTime()+31*86400000||Date.parse(p.from)<booking.created_at.getTime()||
        (g.legalUntil!==null&&Date.parse(p.until)>g.legalUntil.getTime()))throw conflict('invalid_planning_window');
      await requireScheduledWorker(q,p,worker,p.from,p.until);
      const finalClock=await q.one<{at:Date}>('select clock_timestamp() as at');
      if(!finalClock||!time(finalClock.at)||Date.parse(p.from)<finalClock.at.getTime()||
        (g.legalUntil!==null&&g.legalUntil<=finalClock.at))throw conflict('invalid_planning_window');
      const inserted=await q.one<AssignmentRow>(`insert into sto_work_assignments
        (organization_id,center_id,legal_period_id,request_id,booking_id,worker_id,membership_id,kind,starts_at,ends_at,created_by)
        values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
        on conflict (organization_id,center_id,legal_period_id,created_by,request_id) do nothing returning *`,
        [p.organizationId,p.centerId,p.periodId,p.requestId,p.bookingId,p.workerId,worker.membershipId,p.kind,p.from,p.until,actorId]);
      if(inserted)return result(inserted,false);
      const replay=await q.one<AssignmentRow>(`select * from sto_work_assignments
        where organization_id=$1 and center_id=$2 and legal_period_id=$3 and created_by=$4 and request_id=$5 for update`,
        [p.organizationId,p.centerId,p.periodId,actorId,p.requestId]);
      if(!replay||!sameWorkPlan(p,rowPlan(replay))||replay.membership_id!==worker.membershipId)throw conflict('request_reused');
      return result(replay,true);
    });}catch(e){
      if((e as {code?:string})?.code==='23P01')throw conflict('worker_schedule_conflict','Интервал назначения пересекается с другой записью');
      throw e;
    }
  }

  async cancel(actorId:string,input:unknown){
    let p:ReturnType<typeof parseWorkCancel>;try{p=parseWorkCancel(input);}catch{throw bad('validation','Проверьте отмену');}
    if(this.db.driver!=='pg')throw unavailable();
    return this.db.tx(async q=>{
      await this.manager(q,actorId,p);
      const row=await q.one<AssignmentRow>(`select * from sto_work_assignments where id=$1 and organization_id=$2
        and center_id=$3 and legal_period_id=$4 for update`,[p.assignmentId,p.organizationId,p.centerId,p.periodId]);
      if(!row)throw notFound();
      if(await q.one('select id from sto_joint_resource_plans where assignment_id=$1',[row.id]))throw conflict('joint_plan_required','Отмените совместное назначение целиком');
      if(row.cancelled_at){
        if(row.cancelled_by!==actorId||row.cancel_reason!==p.reason)throw conflict('already_cancelled');
        return {assignmentId:row.id,cancelledAt:row.cancelled_at.toISOString(),replayed:true};
      }
      const updated=await q.one<AssignmentRow>(`update sto_work_assignments
        set cancelled_at=clock_timestamp(),cancelled_by=$2,cancel_reason=$3
        where id=$1 and cancelled_at is null returning *`,[row.id,actorId,p.reason]);
      if(!updated?.cancelled_at)throw conflict('assignment_changed');
      return {assignmentId:updated.id,cancelledAt:updated.cancelled_at.toISOString(),replayed:false};
    });
  }
}
