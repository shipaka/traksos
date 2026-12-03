import type {Queryable} from '../db/index.ts';
import {slot,moscowNow,type Schedule} from '../domain/schedule.ts';
import {performerKindFor} from '../domain/dispatch.ts';
import type {DistantOfferTerms} from '../domain/sosDistantConsent.ts';
import {eligibleDistantProfile} from './sosDistantOfferEvidence.ts';
import {lockedDistantSettings} from './sosDistantCanonicalQuote.ts';

interface AvailabilityProfile {
  status:string;deleted_at:unknown;roles:string[];kind:string;specialties:string[];
  paused:boolean;verification:string;brands:Record<string,string>|null;
  extras:{vacation?:boolean;takes?:string[]}|null;accepts_group:boolean;
  schedule:Schedule|null;
}
interface AvailabilityOrder {
  service:string;client_id:string;created_by:string;brand:string|null;cargo:string|null;
  group_trip:boolean;verified_only:boolean;
}
export function fitsDistantArrivalWindow(schedule:Schedule|null,from:Date,to:Date){
  const start=from.getTime(),end=to.getTime();
  if(!Number.isFinite(start)||!Number.isFinite(end)||end<=start)return false;
  const last=new Date(end-1);
  // No manual "on line until tonight" override for a future commitment.
  if(slot(schedule,from)!=='work'||slot(schedule,last)!=='work')return false;
  if(schedule?.on===true){
    const fmt=new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Moscow',year:'numeric',month:'2-digit',day:'2-digit'});
    if(fmt.format(from)!==fmt.format(last)||moscowNow(from).minutes>moscowNow(last).minutes)return false;
  }
  return true;
}

/** Conservative snapshot, not an actual reservation. Reuse the canonical
 * busy/reservation checks instead of creating a second calendar. */
export interface DistantExistingAvailability {
  busyWith(q:Queryable,performerId:string,exceptOrderId:string|null):Promise<boolean>;
  hasUpcomingReservation(q:Queryable,performerId:string):Promise<boolean>;
}
export function createDistantAvailability(existing:DistantExistingAvailability){
  return async(q:Queryable,t:DistantOfferTerms)=>{
    const o=await q.one<AvailabilityOrder>(`select service,client_id,created_by,brand,cargo,group_trip,verified_only
      from orders where id=$1 and status='no_performer' and is_sos=true and performer_id is null`,[t.orderId]);
    if(!o||o.created_by===t.performerId||o.client_id===t.performerId)return false;
    // Existing assignment and reservation writers serialize on this profile.
    const p=await q.one<AvailabilityProfile>(`select u.status,u.deleted_at,u.roles,p.kind,p.specialties,p.paused,
      p.verification,p.brands,p.extras,p.accepts_group,p.schedule
      from users u join performer_profiles p on p.user_id=u.id where p.user_id=$1
      for update of p for share of u`,[t.performerId]);
    if(!p||p.kind!==performerKindFor(o.service)||!eligibleDistantProfile(p,o,t)||
      !fitsDistantArrivalWindow(p.schedule,new Date(t.arrivalFrom),new Date(t.arrivalTo)))return false;
    if(await existing.busyWith(q,t.performerId,t.orderId)||await existing.hasUpcomingReservation(q,t.performerId))return false;
    const block=await q.one(`select 1 from performer_blocks where client_id=$1 and performer_id=$2
      union select 1 from client_prefs where client_id=$1 and performer_id=$2 and pref='hide'`,
      [t.customerId,t.performerId]);
    if(block)return false;
    const cfg=await lockedDistantSettings(q);
    const debt=await q.one<{debt:string}>(`select coalesce(-sum(amount),0)::text as debt
      from ledger_entries where performer_id=$1 and kind in ('cash_commission','cash_commission_paid')`,[t.performerId]);
    const amount=Number(debt?.debt);
    return !!debt&&Number.isSafeInteger(amount)&&Number.isSafeInteger(cfg.fees.cashDebtLimit)&&
      cfg.fees.cashDebtLimit>=0&&amount<=cfg.fees.cashDebtLimit;
  };
}
