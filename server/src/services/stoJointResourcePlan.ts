import {requireScheduledWorker} from './stoWorkerSchedule.ts';
import type {Db,Queryable} from '../db/index.ts';
import {bad,conflict,forbidden,HttpError,notFound} from '../http/router.ts';
import {parseJointCommand,jointWorkPlan,type JointCommand} from '../domain/stoJointResourcePlan.ts';
import {coversWorkPlan} from '../domain/stoWorkAssignments.ts';
import {fitsBayPlan} from '../domain/stoBayOperations.ts';
import type {StoWorkAuthority} from './stoWorkAssignmentStore.ts';
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const time=(x:Date)=>x instanceof Date&&Number.isFinite(x.getTime());
const unavailable=()=>new HttpError(503,'sto_joint_unavailable','Совместное планирование недоступно');
const allowed=['expected','arrived','diagnostics','in_work','waiting_part','agreeing'];
const scope='organization_id=$1 and center_id=$2 and legal_period_id=$3';
type Pair={id:string;booking_id:string;bay_plan_id:string;assignment_id:string;cancelled_at:Date|null;
  cancelled_by:string|null;cancel_request_id:string|null;cancel_reason:string|null;exact?:boolean};
type Child={id:string;booking_id:string;starts_at:Date;ends_at:Date;cancelled_at:Date|null};
const result=(p:Pair,replayed:boolean)=>({pairId:p.id,bayPlanId:p.bay_plan_id,assignmentId:p.assignment_id,replayed});
export class StoJointResourcePlan{
  constructor(private db:Db,private authority:StoWorkAuthority){}
  private async lock(q:Queryable,actor:string,c:JointCommand){
    if(!uuid.test(actor))throw forbidden();
    const g=await this.authority.lockManager(q,actor,c);
    if(!g||g.actorId!==actor||g.organizationId!==c.organizationId||g.centerId!==c.centerId||g.periodId!==c.periodId||
      !uuid.test(g.centerOwnerId)||!time(g.legalFrom)||(g.legalUntil!==null&&(!time(g.legalUntil)||g.legalUntil<=g.legalFrom)))throw forbidden();
    const center=await q.one('select id from service_centers where id=$1 and owner_id=$2 for update',[c.centerId,g.centerOwnerId]);
    const user=await q.one(`select id from users where id=$1 and status='active' and deleted_at is null
      and delete_requested_at is null and admin_preview_until is null for share`,[actor]);
    const clock=await q.one<{at:Date}>('select clock_timestamp() as at');
    if(!clock||!time(clock.at))throw unavailable();
    if(!center||!user||g.legalFrom>clock.at||(g.legalUntil!==null&&g.legalUntil<=clock.at))throw forbidden();
    return {g,now:clock.at};
  }
  async change(actor:string,input:unknown){
    let c:JointCommand;try{c=parseJointCommand(input);}catch{throw bad('validation','Проверьте совместное назначение');}
    if(this.db.driver!=='pg')throw unavailable();
    try{return await this.db.tx(async q=>{
      const {g,now}=await this.lock(q,actor,c);
      const args=[c.organizationId,c.centerId,c.periodId];
      if(c.action!=='cancel'){
        const old=await q.one<Pair>(`select *,payload=$6::jsonb as exact from sto_joint_resource_plans
          where ${scope} and created_by=$4 and request_id=$5 for update`,[...args,actor,c.requestId,JSON.stringify(c)]);
        if(old){if(!old.exact)throw conflict('request_reused');return result(old,true);}
      }
      let prior:Pair|null=null;
      if(c.action!=='create'){
        prior=await q.one<Pair>(`select * from sto_joint_resource_plans where ${scope} and id=$4 for update`,[...args,c.priorPairId]);
        if(!prior)throw notFound();
        if(prior.cancelled_at){
          if(c.action==='cancel'&&prior.cancelled_by===actor&&prior.cancel_request_id===c.requestId&&prior.cancel_reason===c.reason){
            const successor=await q.one('select id from sto_joint_resource_plans where prior_pair_id=$1',[prior.id]);
            if(!successor)return result(prior,true);
          }
          throw conflict('joint_plan_changed');
        }
        if(c.action==='replace'&&prior.booking_id!==c.bookingId)throw conflict('joint_booking_changed');
      }
      const bookingId=c.action==='cancel'?prior!.booking_id:c.bookingId;
      const booking=await q.one<{id:string;created_at:Date;status:string}>(
        'select id,created_at,status from service_bookings where id=$1 and center_id=$2 for update',[bookingId,c.centerId]);
      if(!booking||!time(booking.created_at)||booking.created_at<g.legalFrom||booking.created_at>now)throw notFound();
      let workerMembership:string|null=null;
      if(c.action!=='cancel'){
        const plan=jointWorkPlan(c),worker=await this.authority.lockWorker(q,c,c.workerId);
        if(!worker||!coversWorkPlan(plan,worker))throw forbidden();
        workerMembership=worker.membershipId;
        await requireScheduledWorker(q,c,worker,c.from,c.until);
        const account=await q.one(`select id from users where id=$1 and status='active' and deleted_at is null
          and delete_requested_at is null and admin_preview_until is null for share`,[c.workerId]);
        if(!account)throw forbidden();
        const bay=await q.one<{created_at:Date;retired_at:Date|null}>(`select created_at,retired_at from sto_branch_bays where ${scope} and id=$4 for update`,[...args,c.bayId]);
        if(!bay||!time(bay.created_at)||bay.created_at<g.legalFrom||bay.created_at>now||bay.retired_at)throw conflict('bay_unavailable');
      }
      // Exact paired children must still be active and have identical intervals.
      // No replacement of ongoing/completed plans; physical repair is unaffected.
      let child:Child|null=null;
      if(prior){
        child=await q.one<Child>(`select id,booking_id,starts_at,ends_at,cancelled_at from sto_branch_bay_plans where ${scope} and id=$4 for update`,[...args,prior.bay_plan_id]);
        const work=await q.one<Child>(`select id,booking_id,starts_at,ends_at,cancelled_at from sto_work_assignments where ${scope} and id=$4 for update`,[...args,prior.assignment_id]);
        if(!child||!work||child.cancelled_at||work.cancelled_at||child.booking_id!==bookingId||work.booking_id!==bookingId||
          !time(child.starts_at)||!time(child.ends_at)||!time(work.starts_at)||!time(work.ends_at)||
          child.starts_at.getTime()!==work.starts_at.getTime()||child.ends_at.getTime()!==work.ends_at.getTime())throw conflict('joint_plan_changed');
      }
      const clock=await q.one<{at:Date}>('select clock_timestamp() as at');
      if(!clock||!time(clock.at)||clock.at<now||(g.legalUntil!==null&&clock.at>=g.legalUntil))throw forbidden();
      if(child&&child.starts_at<=clock.at)throw conflict('joint_plan_started');
      if(c.action!=='cancel'&&(!allowed.includes(booking.status)||!fitsBayPlan(c.from,c.until,clock.at,booking.created_at,g.legalUntil)))throw conflict('invalid_planning_window');
      if(prior&&c.action!=='create'){
        const values=[clock.at,actor,c.reason];
        const a=await q.one('update sto_branch_bay_plans set cancelled_at=$2,cancelled_by=$3,cancel_reason=$4 where id=$1 and cancelled_at is null returning id',[prior.bay_plan_id,...values]);
        const b=await q.one('update sto_work_assignments set cancelled_at=$2,cancelled_by=$3,cancel_reason=$4 where id=$1 and cancelled_at is null returning id',[prior.assignment_id,...values]);
        const p=await q.one<Pair>('update sto_joint_resource_plans set cancelled_at=$2,cancelled_by=$3,cancel_reason=$4,cancel_request_id=$5 where id=$1 and cancelled_at is null returning *',[prior.id,...values,c.requestId]);
        if(!a||!b||!p)throw conflict('joint_plan_changed');
        if(c.action==='cancel')return result(p,false);
      }
      if(c.action==='cancel')throw unavailable();
      const bay=await q.one<{id:string}>(`insert into sto_branch_bay_plans
        (organization_id,center_id,legal_period_id,bay_id,booking_id,starts_at,ends_at,created_by,request_id)
        values($1,$2,$3,$4,$5,$6,$7,$8,$9) returning id`,[...args,c.bayId,bookingId,c.from,c.until,actor,c.requestId]);
      const work=await q.one<{id:string}>(`insert into sto_work_assignments
        (organization_id,center_id,legal_period_id,booking_id,worker_id,membership_id,kind,starts_at,ends_at,created_by,request_id)
        values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) returning id`,[...args,bookingId,c.workerId,workerMembership,c.workKind,c.from,c.until,actor,c.requestId]);
      if(!bay||!work)throw unavailable();
      const pair=await q.one<Pair>(`insert into sto_joint_resource_plans
        (organization_id,center_id,legal_period_id,booking_id,bay_plan_id,assignment_id,request_id,created_by,payload,prior_pair_id)
        values($1,$2,$3,$4,$5,$6,$7,$8,$9::jsonb,$10) returning *`,[...args,bookingId,bay.id,work.id,c.requestId,actor,JSON.stringify(c),prior?.id??null]);
      if(!pair)throw unavailable();
      return result(pair,false);
    });}catch(e){
      const code=(e as {code?:string})?.code;
      if(code==='23P01')throw conflict('joint_schedule_conflict','Пост или работник уже назначен на этот интервал');
      if(code==='23505')throw conflict('joint_request_conflict','Запрос или назначение уже существует');
      throw e;
    }
  }
}
