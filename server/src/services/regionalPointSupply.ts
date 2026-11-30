import type { Queryable } from '../db/index.ts';
import { performerKindFor, rankCandidates, type Candidate } from '../domain/dispatch.ts';

const services = ['electric','air','autonomy','tyre','hydraulics','diag','tow'] as const;
type Service = typeof services[number];
type Scope = {service:Service;lat:number;lng:number;brand:string|null;groupTrip:boolean;cargo?:string|null};
type Policy = {radiusKm:number;maxLocationAgeMs:number;cashDebtLimit:number};
type Environment = 'production'|'sandbox'|'unknown';
type Profile = Candidate & {location_at:Date|null};
type Row = {observed_at:Date;profile:Profile|null};
const limit=5000;
const validPoint=(lat:number,lng:number)=>Number.isFinite(lat)&&Number.isFinite(lng)&&Math.abs(lat)<=90&&Math.abs(lng)<=180&&!(lat===0&&lng===0);

// This is a single-point, current, conservative observation. It is NOT a count
// of all connected partners in a region, past shift capacity or guaranteed offers.
export async function readRegionalPointSupply(db:Queryable,scope:Scope,policy:Policy,environment:Environment) {
  if(!services.includes(scope.service)||!validPoint(scope.lat,scope.lng)||typeof scope.groupTrip!=='boolean'||
     (scope.brand!==null&&(typeof scope.brand!=='string'||scope.brand.length>100))||
     (scope.cargo!=null&&(typeof scope.cargo!=='string'||scope.cargo.length>100))||
     !Number.isFinite(policy.radiusKm)||policy.radiusKm<=0||policy.radiusKm>1000||
     !Number.isSafeInteger(policy.maxLocationAgeMs)||policy.maxLocationAgeMs<=0||policy.maxLocationAgeMs>86400000||
     !Number.isSafeInteger(policy.cashDebtLimit)||policy.cashDebtLimit<0)
    throw new Error('Invalid point supply scope or policy');
  if(environment!=='production')return {coverage:'unavailable' as const,reason:'non_production_or_unknown' as const,observedAt:null,counts:null};
  // Match current dispatch occupancy filters, additionally requiring approved,
  // truly online profiles and excluding preview accounts. No customer-specific
  // exclusions, preferred invitations or progressive road-ETA stages are applied.
  const rows=await db.query<Row>(`
    with clock as (select statement_timestamp() as observed_at),
    candidates as (
      select p.user_id,p.kind,p.specialties,p.brands,p.is_priority,p.paused,p.line_status,p.verification,
        p.lat,p.lng,p.location_at,p.prep_minutes,u.rating,p.accepts_group,u.status as user_status,
        p.schedule,p.off_schedule_until,p.extras,
        (select coalesce(-sum(amount),0)::text from ledger_entries l
         where l.performer_id=p.user_id and l.kind in ('cash_commission','cash_commission_paid')) as cash_debt
      from performer_profiles p join users u on u.id=p.user_id cross join clock
      where p.kind=$1 and u.status='active' and u.deleted_at is null and u.admin_preview_until is null
        and ((p.kind='master' and 'master'=any(u.roles)) or (p.kind='tow' and 'tow'=any(u.roles)))
        and p.verification='approved' and p.line_status='online' and not p.paused
        and not exists (select 1 from performer_time_reservations r where r.performer_id=p.user_id
          and r.status='confirmed' and r.ends_at>clock.observed_at)
        and not exists (select 1 from orders x where x.performer_id=p.user_id
          and x.status in ('accepted','en_route','arrived','working','awaiting_confirmation')
          and not (x.status='awaiting_confirmation' and (x.service='consult' or exists (
            select 1 from order_unilateral_closures uc where uc.order_id=x.id and uc.status in ('pending_client','disputed')))))
      order by p.user_id limit $2
    )
    select clock.observed_at,case when c.user_id is null then null else to_jsonb(c) end as profile
    from clock left join candidates c on true
  `,[performerKindFor(scope.service),limit+1]);
  const observed=new Date(rows[0]?.observed_at??NaN);
  if(!Number.isFinite(+observed))throw new Error('Missing supply observation timestamp');
  const observedAt=observed.toISOString();
  if(rows.length>limit)return {coverage:'unavailable' as const,reason:'cohort_limit' as const,observedAt,counts:null};
  const unique=new Map<string,Profile>();
  for(const r of rows)if(r.profile){
    if(unique.has(r.profile.user_id))throw new Error('Duplicate supply identity');
    const debt=Number(r.profile.cash_debt);
    if(!Number.isSafeInteger(debt))throw new Error('Invalid supply debt observation');
    unique.set(r.profile.user_id,{...r.profile,cash_debt:debt});
  }
  const eligible=new Set(rankCandidates({service:scope.service,brand:scope.brand,lat:null,lng:null,group_trip:scope.groupTrip,verified_only:true,cargo:scope.cargo},
    [...unique.values()],{radiusKm:policy.radiusKm,maxCandidates:limit,cashDebtLimit:policy.cashDebtLimit,now:observed}).map(r=>r.user_id));
  let unknownPosition=0;const fresh:Profile[]=[];
  for(const id of eligible){
    const p=unique.get(id)!;
    const age=p.location_at==null?NaN:+observed-+new Date(p.location_at);
    if(p.lat==null||p.lng==null||!validPoint(p.lat,p.lng)||!Number.isFinite(age)||age<0||age>policy.maxLocationAgeMs)unknownPosition++;
    else fresh.push(p);
  }
  const nearby=rankCandidates({service:scope.service,brand:scope.brand,lat:scope.lat,lng:scope.lng,group_trip:scope.groupTrip,verified_only:true,cargo:scope.cargo},
    fresh,{radiusKm:policy.radiusKm,maxCandidates:limit,cashDebtLimit:policy.cashDebtLimit,now:observed});
  return {coverage:'partial' as const,reason:'current_point_only' as const,observedAt,
    counts:{nearbyVerifiedOnline:nearby.length,eligibleUnknownPosition:unknownPosition,eligibleFreshOutsideRadius:fresh.length-nearby.length}};
}
