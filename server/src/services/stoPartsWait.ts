import type {Db,Queryable} from '../db/index.ts';
import {bad,conflict,forbidden,HttpError,notFound,type AuthUser} from '../http/router.ts';
import {currentWaitState,isWaitId,parseWaitDetails,waitDuration,type WaitDetails,type WaitReason} from '../domain/stoPartsWait.ts';
export type Booking={id:string;center_id:string;client_id:string;status:string};
// Mandatory trusted source must lock verified legal/ownership epochs and historical access.
// Current station ownership alone does not grant historical access after a transfer.
export interface StoWaitAuthority {
  lockWholeBookingHistory(q:Queryable,actorId:string,booking:Readonly<Booking>):Promise<boolean>;
}
// Separate direct-customer historical access; never infer it from driver membership.
export interface StoWaitCustomerAuthority {
  lockWholeCustomerHistory(q:Queryable,actorId:string,booking:Readonly<Booking>):Promise<boolean>;
}
type Interval={id:string;started_at:Date;ended_at:Date|null;exit_status:string|null};
type Details={revision:number;request_id:string;actor_id:string;reason:WaitReason;forecast_at:Date|null;recorded_at:Date};
const unavailable=()=>new HttpError(503,'sto_wait_unavailable','Данные ожидания недоступны');
const view=(d:Details|null)=>d?{revision:d.revision,reason:d.reason,forecastAt:d.forecast_at?.toISOString()??null,
  recordedAt:d.recorded_at.toISOString(),recordedBy:d.actor_id}:null;
export class StoPartsWait {
  constructor(private db:Db,private authority:StoWaitAuthority,private customerAuthority?:StoWaitCustomerAuthority){}
  private async scope(q:Queryable,user:AuthUser,id:string):Promise<Booking>{
    if(!isWaitId(id)||!isWaitId(user.id)||!user.roles.includes('service'))throw forbidden();
    const u=await q.one<{id:string}>(`select id from users where id=$1 and status='active'
      and 'service'=any(roles) and deleted_at is null and delete_requested_at is null and admin_preview_until is null for share`,[user.id]);
    if(!u)throw forbidden();
    const b=await q.one<Booking>('select id,center_id,client_id,status from service_bookings where id=$1 for update',[id]);
    if(!b)throw notFound();
    const c=await q.one<{id:string}>('select id from service_centers where id=$1 and owner_id=$2 for share',[b.center_id,user.id]);
    if(!c||!await this.authority.lockWholeBookingHistory(q,user.id,b))throw forbidden();
    return b;
  }
  private async customerScope(q:Queryable,user:AuthUser,id:string):Promise<Booking>{
    if(!this.customerAuthority||!isWaitId(id)||!isWaitId(user.id)||!user.roles.includes('client')||user.owner_id)throw forbidden();
    const u=await q.one<{id:string}>(`select id from users where id=$1 and status='active'
      and 'client'=any(roles) and owner_id is null and deleted_at is null and delete_requested_at is null and admin_preview_until is null for share`,[user.id]);
    if(!u)throw forbidden();
    const b=await q.one<Booking>('select id,center_id,client_id,status from service_bookings where id=$1 for update',[id]);
    if(!b||b.client_id!==user.id||!await this.customerAuthority.lockWholeCustomerHistory(q,user.id,b))throw notFound();
    return b;
  }
  async capability(user:AuthUser,id:string,side:'station'|'customer'){
    if(this.db.driver!=='pg')return false;
    try{return await this.db.tx(async q=>{
      await (side==='station'?this.scope(q,user,id):this.customerScope(q,user,id));
      return true;
    });}catch(e){if(e instanceof HttpError&&(e.status===403||e.status===404))return false;throw e;}
  }
  async read(user:AuthUser,id:string,side:'station'|'customer'='station'){
    if(this.db.driver!=='pg')throw unavailable();
    return this.db.tx(async q=>{
      const b=await (side==='station'?this.scope(q,user,id):this.customerScope(q,user,id));
      const clock=await q.one<{at:Date}>('select clock_timestamp() as at');
      if(!clock)throw unavailable();
      const rows=await q.query<Interval>(`select id,started_at,ended_at,exit_status from sto_parts_wait_intervals
        where booking_id=$1 order by started_at desc,id desc limit 101`,[b.id]);
      const open=await q.query<{id:string}>('select id from sto_parts_wait_intervals where booking_id=$1 and ended_at is null limit 2',[b.id]);
      const state=currentWaitState(b.status,open.length);
      const items=await Promise.all(rows.slice(0,100).map(async i=>{
        const d=await q.one<Details>('select * from sto_parts_wait_details where interval_id=$1 order by revision desc limit 1',[i.id]);
        return {id:i.id,startedAt:i.started_at.toISOString(),endedAt:i.ended_at?.toISOString()??null,exitStatus:i.exit_status,
          observedDurationMs:waitDuration(i.started_at,i.ended_at,clock.at),details:d&&side==='customer'?{reason:d.reason,forecastAt:d.forecast_at?.toISOString()??null,recordedAt:d.recorded_at.toISOString()}:view(d)};
      }));
      return {bookingId:id,observedAt:clock.at.toISOString(),currentState:state,currentIntervalId:open[0]?.id??null,
        items,truncated:rows.length>100,coverage:'recorded_only' as const};
    });
  }
  async update(user:AuthUser,id:string,input:unknown){
    let p:WaitDetails;try{p=parseWaitDetails(input);}catch{throw bad('validation','Проверьте сведения об ожидании');}
    if(this.db.driver!=='pg')throw unavailable();
    return this.db.tx(async q=>{
      const b=await this.scope(q,user,id);
      const i=await q.one<Interval>('select id,started_at,ended_at,exit_status from sto_parts_wait_intervals where id=$1 and booking_id=$2 for update',[p.intervalId,b.id]);
      if(!i)throw notFound();
      const previous=await q.one<Details>('select * from sto_parts_wait_details where interval_id=$1 and request_id=$2',[i.id,p.requestId]);
      if(previous){
        if(previous.actor_id!==user.id||previous.revision!==p.expectedRevision+1||previous.reason!==p.reason||
          (previous.forecast_at?.toISOString()??null)!==p.forecastAt)throw conflict('sto_wait_retry_mismatch');
        return {intervalId:i.id,details:view(previous),replayed:true};
      }
      if(b.status!=='waiting_part'||i.ended_at!==null)throw conflict('sto_wait_closed');
      const last=await q.one<Details>('select * from sto_parts_wait_details where interval_id=$1 order by revision desc limit 1',[i.id]);
      if((last?.revision??0)!==p.expectedRevision)throw conflict('sto_wait_changed');
      const clock=await q.one<{at:Date}>('select clock_timestamp() as at');
      if(!clock||!Number.isFinite(clock.at.getTime()))throw unavailable();
      if(p.forecastAt!==null&&Date.parse(p.forecastAt)<clock.at.getTime())throw bad('sto_wait_forecast','Прогноз не может быть в прошлом');
      const d=await q.one<Details>(`insert into sto_parts_wait_details(interval_id,revision,request_id,actor_id,reason,forecast_at,recorded_at)
        values($1,$2,$3,$4,$5,$6,$7) returning *`,[i.id,p.expectedRevision+1,p.requestId,user.id,p.reason,p.forecastAt,clock.at]);
      if(!d)throw unavailable();
      return {intervalId:i.id,details:view(d),replayed:false};
    });
  }
}
