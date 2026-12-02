import type {Db,Queryable} from '../db/index.ts';
import {bad,conflict,forbidden,HttpError,notFound} from '../http/router.ts';
import type {StoWorkAuthority} from './stoWorkAssignmentStore.ts';
import type {WorkScope} from '../domain/stoWorkAssignments.ts';
import {fitsBayPlan,parseBayCommand,type BayCommand} from '../domain/stoBayOperations.ts';
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const time=(x:Date)=>x instanceof Date&&Number.isFinite(x.getTime());
const unavailable=()=>new HttpError(503,'sto_bay_unavailable','Управление постами недоступно');
type BayRow={id:string;label:string;retired_at:Date|null;created_at:Date};
type ObsRow={id:string;bay_id:string;state:string;booking_id:string|null;expected_observation_id:string|null;observed_at:Date};
type PlanRow={id:string;bay_id:string;booking_id:string;starts_at:Date;ends_at:Date;cancelled_at:Date|null;cancelled_by:string|null;cancel_reason:string|null};
const active=['expected','arrived','diagnostics','in_work','waiting_part','agreeing'];
const actual=['arrived','diagnostics','in_work','waiting_part','agreeing','ready'];
const scopeArgs=(c:WorkScope)=>[c.organizationId,c.centerId,c.periodId];
const scoped='organization_id=$1 and center_id=$2 and legal_period_id=$3';
/** Candidate only. Authority must hold verified scope/capability and canonical
 * legal epoch locks, and coordinate all writers/revocations until commit. */
export class StoBayOperations{
  constructor(private db:Db,private authority:StoWorkAuthority){}
  private async manager(q:Queryable,actor:string,c:WorkScope){
    if(!uuid.test(actor))throw forbidden();
    const g=await this.authority.lockManager(q,actor,c);
    if(!g||g.actorId!==actor||g.organizationId!==c.organizationId||g.centerId!==c.centerId||g.periodId!==c.periodId||
      !uuid.test(g.centerOwnerId)||!time(g.legalFrom)||(g.legalUntil!==null&&(!time(g.legalUntil)||g.legalUntil<=g.legalFrom)))throw forbidden();
    // Exclusive canonical center lock serializes cooperating bay writers and
    // provides deterministic retry lookup even for an as-yet nonexistent bay.
    const center=await q.one<{id:string}>('select id from service_centers where id=$1 and owner_id=$2 for update',[c.centerId,g.centerOwnerId]);
    const user=await q.one<{id:string}>(`select id from users where id=$1 and status='active'
      and deleted_at is null and delete_requested_at is null and admin_preview_until is null for share`,[actor]);
    const clock=await q.one<{at:Date}>('select clock_timestamp() as at');
    if(!clock||!time(clock.at))throw unavailable();
    if(!center||!user||g.legalFrom>clock.at||(g.legalUntil!==null&&g.legalUntil<=clock.at))throw forbidden();
    return {g,now:clock.at};
  }
  async change(actor:string,input:unknown){
    let c:BayCommand;try{c=parseBayCommand(input);}catch{throw bad('validation','Проверьте данные поста');}
    if(this.db.driver!=='pg')throw unavailable();
    try{return await this.db.tx(async q=>{
      const {g,now}=await this.manager(q,actor,c),args=scopeArgs(c);
      if(c.kind==='create'){
        const old=await q.one<BayRow>(`select id,label,retired_at,created_at from sto_branch_bays where ${scoped} and created_by=$4 and request_id=$5`,[...args,actor,c.requestId]);
        if(old){if(old.label!==c.label)throw conflict('request_reused');return {kind:c.kind,id:old.id,replayed:true};}
        const row=await q.one<BayRow>(`insert into sto_branch_bays(organization_id,center_id,legal_period_id,label,created_by,request_id,created_at)
          values($1,$2,$3,$4,$5,$6,$7) returning id,label,retired_at,created_at`,[...args,c.label,actor,c.requestId,now]);
        if(!row)throw unavailable();
        return {kind:c.kind,id:row.id,replayed:false};
      }
      if(c.kind==='cancel'){
        const row=await q.one<PlanRow>(`select * from sto_branch_bay_plans where ${scoped} and id=$4 for update`,[...args,c.planId]);
        if(!row)throw notFound();
        if(await q.one('select id from sto_joint_resource_plans where bay_plan_id=$1',[row.id]))throw conflict('joint_plan_required','Отмените совместное назначение целиком');
        if(row.cancelled_at){
          if(row.cancelled_by!==actor||row.cancel_reason!==c.reason)throw conflict('already_cancelled');
          return {kind:c.kind,id:row.id,replayed:true};
        }
        // Cancellation is not a claim that the physical bay has become free.
        const updated=await q.one<PlanRow>(`update sto_branch_bay_plans set cancelled_at=clock_timestamp(),cancelled_by=$2,cancel_reason=$3
          where id=$1 and cancelled_at is null returning *`,[row.id,actor,c.reason]);
        if(!updated)throw conflict('plan_changed');
        return {kind:c.kind,id:row.id,replayed:false};
      }
      const bay=await q.one<BayRow>(`select id,label,retired_at,created_at from sto_branch_bays where ${scoped} and id=$4 for update`,[...args,c.bayId]);
      if(!bay||!time(bay.created_at)||bay.created_at<g.legalFrom||bay.created_at>now)throw notFound();
      if(c.kind==='observe'){
        const old=await q.one<ObsRow>(`select * from sto_branch_bay_observations where ${scoped} and recorded_by=$4 and request_id=$5`,[...args,actor,c.requestId]);
        if(old){
          if(old.bay_id!==bay.id||old.state!==c.state||old.booking_id!==c.bookingId||old.expected_observation_id!==c.expectedObservationId)throw conflict('request_reused');
          return {kind:c.kind,id:old.id,replayed:true};
        }
      }else{
        const old=await q.one<PlanRow>(`select * from sto_branch_bay_plans where ${scoped} and created_by=$4 and request_id=$5`,[...args,actor,c.requestId]);
        if(old){
          if(old.bay_id!==bay.id||old.booking_id!==c.bookingId||old.starts_at.toISOString()!==c.from||old.ends_at.toISOString()!==c.until)throw conflict('request_reused');
          return {kind:c.kind,id:old.id,replayed:true};
        }
      }
      if(bay.retired_at)throw conflict('bay_retired');
      const booking=c.bookingId===null?null:await q.one<{id:string;created_at:Date;status:string}>(
        'select id,created_at,status from service_bookings where id=$1 and center_id=$2 for update',[c.bookingId,c.centerId]);
      if(c.bookingId!==null&&(!booking||!time(booking.created_at)||booking.created_at<g.legalFrom||booking.created_at>now))throw notFound();
      if(c.kind==='observe'){
        if(booking&&!actual.includes(booking.status))throw conflict('booking_not_in_repair');
        const latest=await q.one<ObsRow>(`select * from sto_branch_bay_observations where ${scoped} and bay_id=$4 order by observed_at desc,id desc limit 1`,[...args,bay.id]);
        if((latest?.id??null)!==c.expectedObservationId)throw conflict('observation_changed');
        const stamp=await q.one<{at:Date}>('select clock_timestamp() as at');
        if(!stamp||!time(stamp.at)||stamp.at<now||(latest&&stamp.at<=latest.observed_at)||
          (g.legalUntil!==null&&stamp.at>=g.legalUntil))throw conflict('observation_clock_changed');
        const row=await q.one<ObsRow>(`insert into sto_branch_bay_observations
          (organization_id,center_id,legal_period_id,bay_id,booking_id,state,observed_at,recorded_at,recorded_by,request_id,expected_observation_id)
          values($1,$2,$3,$4,$5,$6,$7,$7,$8,$9,$10) returning *`,[...args,bay.id,c.bookingId,c.state,stamp.at,actor,c.requestId,c.expectedObservationId]);
        if(!row)throw unavailable();
        return {kind:c.kind,id:row.id,replayed:false};
      }
      const clock=await q.one<{at:Date}>('select clock_timestamp() as at');
      if(!booking||!clock||!time(clock.at)||!active.includes(booking.status)||
         !fitsBayPlan(c.from,c.until,clock.at,booking.created_at,g.legalUntil))throw conflict('invalid_planning_window');
      const row=await q.one<PlanRow>(`insert into sto_branch_bay_plans
        (organization_id,center_id,legal_period_id,bay_id,booking_id,starts_at,ends_at,created_by,request_id)
        values($1,$2,$3,$4,$5,$6,$7,$8,$9) returning *`,[...args,bay.id,booking.id,c.from,c.until,actor,c.requestId]);
      if(!row)throw unavailable();
      return {kind:c.kind,id:row.id,replayed:false};
    });}catch(e){
      const code=(e as {code?:string})?.code;
      if(code==='23P01')throw conflict('bay_plan_overlap','План пересекается с другим назначением поста или заявки');
      if(code==='23505')throw conflict('bay_duplicate','Пост или запрос уже существует');
      throw e;
    }
  }
}
