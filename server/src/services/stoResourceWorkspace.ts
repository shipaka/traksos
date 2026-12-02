import {moscowDay,shiftDayStart,shiftDayLoad} from '../domain/stoWorkerSchedule.ts';
import {readWorkerSchedule} from './stoWorkerSchedule.ts';
import type {Db,Queryable} from '../db/index.ts';
import {forbidden,HttpError} from '../http/router.ts';
import {projectStoBranchCapacity,type Observation,type Reservation} from '../domain/stoBranchCapacity.ts';
import {workKinds,type WorkKind,type WorkScope} from '../domain/stoWorkAssignments.ts';
import type {StoWorkAuthority} from './stoWorkAssignmentStore.ts';
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const unavailable=()=>new HttpError(503,'sto_resources_unavailable','Данные ресурсов недоступны');
const ms=(d:Date)=>{if(!(d instanceof Date)||!Number.isFinite(d.getTime()))throw unavailable();return d.getTime();};
const limited=<T>(a:T[],n:number)=>{if(a.length>n)throw unavailable();return a;};
export interface StoResourceAuthority extends StoWorkAuthority{
  // Resolve current verified legal period and permitted worker candidates under
  // the same canonical locks. No inference from account roles or INN.
  resolvePeriod(q:Queryable,actor:string,organizationId:string,centerId:string):Promise<string|null>;
  workerCandidates(q:Queryable,scope:WorkScope):Promise<readonly string[]>;
}
const scopeWhere='organization_id=$1 and center_id=$2 and legal_period_id=$3';
export class StoResourceWorkspace{
  constructor(private db:Db,private authority:StoResourceAuthority,private observationMaxAgeMs:number){}
  async read(actor:string,organizationId:string,centerId:string){
    if(![actor,organizationId,centerId].every(v=>uuid.test(v)))throw forbidden();
    if(this.db.driver!=='pg'||!Number.isSafeInteger(this.observationMaxAgeMs)||this.observationMaxAgeMs<1)throw unavailable();
    return this.db.tx(async q=>{
      await q.query('set transaction isolation level repeatable read');
      const periodId=await this.authority.resolvePeriod(q,actor,organizationId,centerId);
      if(!periodId||!uuid.test(periodId))throw forbidden();
      const scope={organizationId,centerId,periodId};
      const g=await this.authority.lockManager(q,actor,scope);
      if(!g||g.actorId!==actor||g.organizationId!==organizationId||g.centerId!==centerId||g.periodId!==periodId)throw forbidden();
      const center=await q.one('select id from service_centers where id=$1 and owner_id=$2 for update',[centerId,g.centerOwnerId]);
      const user=await q.one(`select id from users where id=$1 and status='active' and deleted_at is null
        and delete_requested_at is null and admin_preview_until is null for share`,[actor]);
      const clock=await q.one<{at:Date}>('select clock_timestamp() as at');
      if(!clock)throw unavailable();
      const asOf=ms(clock.at),since=ms(g.legalFrom);
      if(!center||!user||since>asOf||(g.legalUntil!==null&&ms(g.legalUntil)<=asOf))throw forbidden();
      const args=[organizationId,centerId,periodId];
      const bookings=limited(await q.query<{id:string;number:number;status:string;created_at:Date}>(`select id,number,status,created_at from service_bookings
        where center_id=$1 and created_at >= $2 and created_at <= $3 order by id limit 20001`,[centerId,g.legalFrom,clock.at]),20000);
      const bookingIds=new Set(bookings.map(b=>b.id));
      const bays=limited(await q.query<{id:string;label:string;retired_at:Date|null;created_at:Date}>(`select id,label,retired_at,created_at from sto_branch_bays where ${scopeWhere} order by id limit 501`,args),500);
      if(bays.some(b=>ms(b.created_at)<since||ms(b.created_at)>asOf))throw unavailable();
      const observations=limited(await q.query<{id:string;bay_id:string;state:Observation['state'];booking_id:string|null;observed_at:Date}>(`select o.id,o.bay_id,o.state,o.booking_id,o.observed_at from sto_branch_bay_observations o
        where ${scopeWhere} and observed_at=(select max(x.observed_at) from sto_branch_bay_observations x where x.bay_id=o.bay_id)
        order by o.id limit 20001`,args),20000);
      const plans=limited(await q.query<{id:string;bay_id:string;booking_id:string;starts_at:Date;ends_at:Date}>(`select id,bay_id,booking_id,starts_at,ends_at from sto_branch_bay_plans
        where ${scopeWhere} and cancelled_at is null and ends_at>$4 order by starts_at,id limit 10001`,[...args,clock.at]),10000);
      const assignments=limited(await q.query<{id:string;worker_id:string;membership_id:string;booking_id:string;kind:WorkKind;starts_at:Date;ends_at:Date}>(`select id,worker_id,membership_id,booking_id,kind,starts_at,ends_at from sto_work_assignments
        where ${scopeWhere} and cancelled_at is null and ends_at>$4 order by starts_at,id limit 10001`,[...args,clock.at]),10000);
      // Both child tables and their linkage are read under the same snapshot.
      // Include a pair if EITHER child is active and future, so a partially
      // cancelled or mismatched pair cannot be silently shown as standalone.
      const pairs=limited(await q.query<{id:string;booking_id:string;bay_plan_id:string;assignment_id:string;cancelled_at:Date|null}>(`select p.id,p.booking_id,p.bay_plan_id,p.assignment_id,p.cancelled_at
        from sto_joint_resource_plans p
        where p.organization_id=$1 and p.center_id=$2 and p.legal_period_id=$3
          and (exists(select 1 from sto_branch_bay_plans b where b.id=p.bay_plan_id and b.cancelled_at is null and b.ends_at>$4)
            or exists(select 1 from sto_work_assignments w where w.id=p.assignment_id and w.cancelled_at is null and w.ends_at>$4))
        order by p.id limit 501`,[...args,clock.at]),500);
      const candidates=await this.authority.workerCandidates(q,scope);
      if(!Array.isArray(candidates)||candidates.length>200||new Set(candidates).size!==candidates.length||candidates.some(v=>!uuid.test(v)))throw unavailable();
      const workers:{id:string;name:string;kinds:WorkKind[];membershipId:string;from:number;until:number|null}[]=[];
      for(const id of [...candidates].sort()){
        const w=await this.authority.lockWorker(q,scope,id);
        if(!w||w.organizationId!==organizationId||w.centerId!==centerId||w.periodId!==periodId||w.workerId!==id||
          !uuid.test(w.membershipId)||ms(w.from)>asOf||(w.until!==null&&ms(w.until)<=asOf)||!Array.isArray(w.kinds)||w.kinds.some(k=>!workKinds.includes(k)))continue;
        const u=await q.one<{name:string|null}>(`select name from users where id=$1 and status='active'
          and deleted_at is null and delete_requested_at is null and admin_preview_until is null for share`,[id]);
        if(u)workers.push({id,name:u.name?.trim().slice(0,120)||'Сотрудник',kinds:[...new Set(w.kinds)],membershipId:w.membershipId,from:ms(w.from),until:w.until===null?null:ms(w.until)});
      }
      const capacity=projectStoBranchCapacity({...scope,since},asOf,this.observationMaxAgeMs,{
        inventoryComplete:true,observationsComplete:true,plansComplete:true,
        bays:bays.map(b=>({id:b.id,centerId,periodId,label:b.label,active:b.retired_at===null})),
        observations:observations.map(o=>({id:o.id,centerId,periodId,bayId:o.bay_id,at:ms(o.observed_at),state:o.state,bookingId:o.booking_id})),
        reservations:plans.map(p=>({id:p.id,centerId,periodId,bayId:p.bay_id,bookingId:p.booking_id,from:ms(p.starts_at),until:ms(p.ends_at),state:'planned'} as Reservation)),
        bookings:bookings.map(b=>({id:b.id,centerId,createdAt:ms(b.created_at)})),
      });
      const work=assignments.map(a=>{
        if(!bookingIds.has(a.booking_id)||!workKinds.includes(a.kind)||ms(a.starts_at)>=ms(a.ends_at))throw unavailable();
        const worker=workers.find(w=>w.id===a.worker_id&&w.membershipId===a.membership_id&&w.kinds.includes(a.kind)&&
          w.from<=ms(a.starts_at)&&(w.until===null||w.until>=ms(a.ends_at)));
        return {id:a.id,workerId:worker?.id??null,bookingId:a.booking_id,kind:a.kind,from:a.starts_at.toISOString(),until:a.ends_at.toISOString()};
      });
      const linked=new Set<string>(),linkedWork=new Set<string>();
      const jointPlans=pairs.map(p=>{
        const b=plans.find(x=>x.id===p.bay_plan_id),w=work.find(x=>x.id===p.assignment_id);
        if(p.cancelled_at||!b||!w||linked.has(b.id)||linkedWork.has(w.id)||p.booking_id!==b.booking_id||
          p.booking_id!==w.bookingId||b.starts_at.toISOString()!==w.from||b.ends_at.toISOString()!==w.until)
          throw unavailable();
        linked.add(b.id);linkedWork.add(w.id);
        return {id:p.id,bookingId:p.booking_id,bayPlanId:b.id,assignmentId:w.id,
          canChange:ms(b.starts_at)>asOf};
      });
      const first=moscowDay(asOf),dayMs=86400000;
      const days=Array.from({length:32},(_,i)=>moscowDay(shiftDayStart(first)+i*dayMs));
      const schedules=[];
      for(const w of workers){
        const recorded=await readWorkerSchedule(q,scope,w.id,w.membershipId,days[0],days[31]);
        const own=work.filter(a=>a.workerId===w.id).map(a=>({from:Date.parse(a.from),until:Date.parse(a.until)}));
        schedules.push({workerId:w.id,membershipId:w.membershipId,days:days.map(day=>{
          const start=shiftDayStart(day),candidate=recorded.find(d=>d.day===day);
          // A shortened current membership cannot revive old schedule evidence.
          const current=candidate&&start+dayMs>Math.max(w.from,since)&&(w.until===null||start<w.until)&&
            candidate.intervals.every(i=>start+i.fromMinute*60000>=Math.max(w.from,since)&&
              start+i.untilMinute*60000<=Math.min(w.until??Infinity,g.legalUntil===null?Infinity:ms(g.legalUntil)))?candidate:null;
          return {day,revision:candidate?.revision??0,state:current?.state??'unknown',
            canEdit:(candidate?.revision??0)<2147483647&&(!candidate||!!current)&&start<Math.min(w.until??Infinity,g.legalUntil===null?Infinity:ms(g.legalUntil)),
            intervals:current?.intervals??[],...shiftDayLoad(current,own,day,asOf)};
        })});
      }
      const end=await q.one<{at:Date}>('select clock_timestamp() as at');
      if(!end||(g.legalUntil!==null&&ms(end.at)>=ms(g.legalUntil)))throw forbidden();
      const choices=bookings.filter(b=>['expected','arrived','diagnostics','in_work','waiting_part','agreeing','ready'].includes(b.status));
      if(choices.length>500||plans.length>500||work.length>500)throw unavailable();
      return {...scope,asOf:clock.at.toISOString(),canAutoBook:false,
        bays:capacity.bays.map(b=>({...b,observationId:observations.filter(o=>o.bay_id===b.bayId).length===1?observations.find(o=>o.bay_id===b.bayId)!.id:null})),
        workers:workers.map(({id,name,kinds})=>({id,name,kinds})),
        bookings:choices.map(b=>({id:b.id,number:String(b.number),status:b.status})),
        plans:plans.map(p=>({id:p.id,bayId:p.bay_id,bookingId:p.booking_id,from:p.starts_at.toISOString(),until:p.ends_at.toISOString()})),
        assignments:work,jointPlans,schedules};
    });
  }
}
