import type { Queryable } from '../db/index.ts';
import { rankCandidates, type Candidate, type DispatchOrder, type RankOptions } from '../domain/dispatch.ts';
import { consultDispatchMode } from '../domain/consultDispatch.ts';

/**
 * Caller must hold the same performer-profile row lock as enlist/accept/choose
 * and keep it through the mutation. Existing busyWith/reservation checks
 * remain mandatory; this guard does not create a second capacity model.
 */
export async function specializedConsultStillEligible(q:Queryable,order:DispatchOrder & {
  id:string;client_id:string;created_by:string;status:string;
},performerId:string,options:RankOptions):Promise<boolean>{
  const mode=consultDispatchMode(order.service,order.estimate);
  if(mode.kind==='legacy')return true;
  if(mode.kind==='invalid'||order.status!=='searching'||
    performerId===order.client_id||performerId===order.created_by)return false;
  // Live user row; the caller owns the profile lock. Share-lock the user
  // so concurrent role removal cannot commit during the guarded transition.
  const row=await q.one<Candidate>(`select p.user_id,p.kind,p.specialties,p.brands,p.is_priority,p.paused,p.line_status,
    p.verification,p.lat,p.lng,p.prep_minutes,u.rating,p.accepts_group,u.status as user_status,
    u.roles as user_roles,p.schedule,p.off_schedule_until,p.extras,
    (select coalesce(-sum(amount),0)::int from ledger_entries l
     where l.performer_id=p.user_id and l.kind in ('cash_commission','cash_commission_paid')) as cash_debt
    from performer_profiles p join users u on u.id=p.user_id
    where p.user_id=$1 and u.deleted_at is null for share of u`,[performerId]);
  if(!row)return false;
  const blocked=await q.one(`select 1 from performer_blocks where client_id=$1 and performer_id=$2
    union select 1 from client_prefs where client_id=$1 and performer_id=$2 and pref='hide' limit 1`,
    [order.client_id,performerId]);
  return !blocked&&rankCandidates(order,[row],{...options,maxCandidates:1}).length===1;
}
