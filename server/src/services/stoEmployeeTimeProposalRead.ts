import type { Db } from '../db/index.ts';
import { forbidden } from '../http/router.ts';
import type { StoTimeActor } from './stoEmployeeWorkTimeStore.ts';

export type ProposalScope={side:'recipient'}|{side:'owner';stationId:string};
type Row={id:string;station_id:string;employee_id:string;booking_id:string|null;
  state:'pending'|'accepted';from_ms:string;to_ms:string};
const limit=100;
/** Minimal active invitation list, no names/phones/customer details or work
 * records. Query only the authenticated recipient or a current owned station.
 * No general account/booking lookup. Empty results do not prove no staff. */
export async function readStoTimeProposals(db:Db,actor:StoTimeActor,scope:ProposalScope) {
  if(db.driver!=='pg' || !/^[0-9a-f]{64}$/.test(actor.sessionId) ||
     actor.user.status!=='active')throw forbidden();
  return db.tx(async q=>{
    const live=await q.one<{ok:boolean}>(`select true as ok from users u join sessions s on s.user_id=u.id
      where u.id=$1 and s.token_hash=$2 and s.expires_at>clock_timestamp()
      and u.status='active' and u.deleted_at is null and u.delete_requested_at is null
      and u.admin_preview_until is null for share of u,s`,[actor.user.id,actor.sessionId]);
    if(live?.ok!==true)throw forbidden();
    if(scope.side==='owner'){
      if(!actor.user.roles.includes('service'))throw forbidden();
      const center=await q.one(`select sc.id from service_centers sc join users u on u.id=sc.owner_id
        where sc.id=$1 and sc.owner_id=$2 and 'service'=any(u.roles) for share of sc,u`,
        [scope.stationId,actor.user.id]);
      if(!center)throw forbidden();
    }
    const rows=await q.query<Row>(`select p.id,p.station_id,p.employee_id,p.booking_id,p.state,
      p.from_ms::text,p.to_ms::text from sto_employee_time_grant_proposals p
      join service_centers sc on sc.id=p.station_id and sc.owner_id=p.owner_id
      join users o on o.id=sc.owner_id
      join users e on e.id=p.employee_id
      where (($1='recipient' and p.employee_id=$2) or
        ($1='owner' and p.owner_id=$2 and p.station_id=$3::uuid))
      and o.status='active' and o.deleted_at is null and o.delete_requested_at is null
      and o.admin_preview_until is null and 'service'=any(o.roles)
      and e.status='active' and e.deleted_at is null and e.delete_requested_at is null and e.admin_preview_until is null
      and p.state in ('pending','accepted')
      and p.to_ms>floor(extract(epoch from clock_timestamp())*1000)
      and (p.booking_id is null or exists(select 1 from service_bookings b
        where b.id=p.booking_id and b.center_id=p.station_id))
      and (p.booking_id is null or exists(select 1 from sto_employee_time_membership_grants m
        where m.station_id=p.station_id and m.employee_id=p.employee_id and m.owner_id=p.owner_id
        and m.revoked_at_ms is null and m.to_ms>floor(extract(epoch from clock_timestamp())*1000)))
      and (p.state='pending' or (p.booking_id is null and exists(select 1
        from sto_employee_time_membership_grants m where m.station_id=p.station_id and m.employee_id=p.employee_id
        and m.owner_id=p.owner_id and m.revoked_at_ms is null and m.to_ms>floor(extract(epoch from clock_timestamp())*1000)))
        or (p.booking_id is not null and exists(select 1 from sto_employee_time_booking_grants a
        where a.station_id=p.station_id and a.employee_id=p.employee_id and a.booking_id=p.booking_id
        and a.owner_id=p.owner_id and a.revoked_at_ms is null and a.to_ms>floor(extract(epoch from clock_timestamp())*1000))))
      order by case when p.state='pending' then 0 else 1 end,p.id limit 101`,
      [scope.side,actor.user.id,scope.side==='owner'?scope.stationId:null]);
    return {items:rows.slice(0,limit).map(r=>{
      const fromMs=Number(r.from_ms),toMs=Number(r.to_ms);
      if(!Number.isSafeInteger(fromMs)||!Number.isSafeInteger(toMs)||fromMs<0||toMs<=fromMs)
        throw Error('invalid STO invitation window');
      return {proposalId:r.id,stationId:r.station_id,employeeId:r.employee_id,
        bookingId:r.booking_id,state:r.state,fromMs,toMs};
    }),truncated:rows.length>limit};
  });
}
