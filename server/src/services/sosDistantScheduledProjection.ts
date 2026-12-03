import type {Db} from '../db/index.ts';
import {bad,conflict,forbidden,HttpError} from '../http/router.ts';
import {sha256} from '../util.ts';
import {scheduledPhase,scheduledActions} from '../domain/sosDistantScheduledLifecycle.ts';
import type {DistantExecutionActor} from './sosDistantExecutionReadiness.ts';

interface Row {
  reservation_id:string;order_id:string;starts_at:Date|string;ends_at:Date|string;
  reservation_status:string;order_status:string;assigned_matches:boolean;
  side:'owner'|'performer';agreement_version:number;
}
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Candidate calendar projection for a specific linked order only.
 * One live scoped statement, no private contacts, location, price, other
 * appointments, or proposed movement metadata. Not a command permission. */
export class SosDistantScheduledProjection {
  constructor(private readonly db:Db){}
  async inspect(actor:DistantExecutionActor,orderId:string){
    if(!uuid.test(orderId))throw bad('validation');
    if(!uuid.test(actor.id)||!/^[A-Za-z0-9_-]{43}$/.test(actor.bearer))throw new HttpError(401,'unauthorized');
    if(this.db.driver!=='pg'||process.env.NODE_ENV==='production')throw conflict('distant_unavailable');
    const result=await this.db.query<Row&{now:Date}>(`
      select r.id as reservation_id,o.id as order_id,r.starts_at,r.ends_at,
        r.status as reservation_status,o.status as order_status,
        coalesce(o.performer_id=r.performer_id,false) as assigned_matches,
        case when r.client_id=u.id then 'owner' else 'performer' end as side,
        r.agreement_version,clock_timestamp() as now
      from performer_time_reservations r
      join orders o on o.id=r.order_id and o.client_id=r.client_id
      join sos_distant_offer_versions v on v.offer_id=r.sos_distant_offer_id
        and v.revision=r.sos_distant_offer_revision and v.order_id=o.id
        and v.customer_id=r.client_id and v.performer_id=r.performer_id
      join sessions s on s.token_hash=$1 and s.user_id=$2 and s.expires_at>clock_timestamp()
      join users u on u.id=s.user_id and u.status='active' and u.deleted_at is null
      where o.id=$3 and r.sos_distant_plan_digest is not null
        and ((r.client_id=u.id and u.owner_id is null and 'client'=any(u.roles) and not ('driver'=any(u.roles)))
          or (r.performer_id=u.id and o.performer_id=u.id and exists(
            select 1 from performer_profiles p where p.user_id=u.id and p.kind=any(u.roles)
            and p.kind=case when o.service='tow' then 'tow' else 'master' end)))
      order by r.created_at desc,r.id limit 2`,[sha256(actor.bearer),actor.id,orderId]);
    // Do not guess which row is authoritative if a future retry lifecycle has
    // created multiple historical appointments. That needs explicit selection.
    if(result.length!==1)throw forbidden('Запись недоступна');
    const row=result[0];
    const startsAt=new Date(row.starts_at).toISOString(),endsAt=new Date(row.ends_at).toISOString();
    const phase=scheduledPhase({orderStatus:row.order_status,reservationStatus:row.reservation_status,
      assignedPerformerMatches:row.assigned_matches,startsAt,endsAt,now:new Date(row.now)});
    return {reservationId:row.reservation_id,orderId:row.order_id,startsAt,endsAt,
      phase,version:row.agreement_version,reviewActions:scheduledActions(phase,row.side)};
  }
}
