import type {Db} from '../db/index.ts';
import type {OrdersService} from './orders.ts';
import type {OffersService} from './offers.ts';
import {scheduledActivationDecision,type ActivationDecision} from '../domain/plannedOrderLifecycle.ts';

export type DueCursor={activationAt:string;orderId:string};
export type DueItem=ActivationDecision&{orderId:string;activationAt:string;workStartsAt:string;reservedUntil:string};
export type DuePage={checkedAt:string;items:DueItem[];next:DueCursor|null;livePaymentVerified:false;releaseEnabled:false};
type Candidate={order_id:string;client_id:string;performer_id:string;activation_at:Date|string;work_starts_at:Date|string;
  work_ends_at:Date|string;reserved_until:Date|string;exact_reservation:boolean;current_authority:boolean;overlap:boolean};
const iso=(value:Date|string)=>new Date(value).toISOString();
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Diagnostic read only. No HTTP, scheduler, notifications or writes.
 * A repeatable-read snapshot keeps due selection and evidence consistent,
 * but cannot authorize a later action. Never inspect a payment row as
 * proof of a real bank hold while production acquiring is unavailable. */
export function createPlannedOrderDueAudit(db:Db,orders:Pick<OrdersService,'busyWith'>,
  offers:Pick<OffersService,'current'>,now:()=>Date,enabled:boolean){
  if(!enabled||db.driver!=='pg')return null;
  return {
    async scan(limit=50,cursor:DueCursor|null=null):Promise<DuePage>{
      if(!Number.isSafeInteger(limit)||limit<1||limit>100)throw new RangeError('Invalid due page size');
      if(cursor&&(!uuid.test(cursor.orderId)||!Number.isFinite(Date.parse(cursor.activationAt))||
        iso(cursor.activationAt)!==cursor.activationAt))throw new RangeError('Invalid due cursor');
      const at=now();
      const checkedAt=iso(at);
      return db.tx(async q=>{
        // No changes or row locks are needed for a diagnostic snapshot.
        // Queryable comes from a new transaction in Db.tx.
        await q.query('set transaction isolation level repeatable read read only');
        const rows=await q.query<Candidate>(`
          select o.id as order_id,o.client_id,o.performer_id,s.activation_at,s.work_starts_at,
            s.work_ends_at,s.reserved_until,
            planned_order_schedule_matches(o.id) as exact_reservation,
            exists(
              select 1 from planned_order_intents i
              join users c on c.id=i.owner_id and c.status='active' and c.deleted_at is null
                and c.owner_id is null and 'client'=any(c.roles) and not ('driver'=any(c.roles))
              join vehicles v on v.id=i.vehicle_id and v.owner_id=c.id
              join users u on u.id=o.performer_id and u.status='active' and u.deleted_at is null
              join performer_profiles p on p.user_id=u.id and p.kind=any(u.roles)
                and p.kind=case when i.service='tow' then 'tow' else 'master' end
                and (p.kind='tow' or i.service=any(p.specialties))
              where i.id=r.planned_intent_id and i.owner_id=o.client_id and i.vehicle_id=o.vehicle_id
                and i.created_by=o.created_by and i.service=o.service
                and i.status='owner_allowed' and i.decided_by=c.id
                and (i.created_by=c.id or (v.driver_id=i.created_by
                  and coalesce(c.fleet->'allow'->>(case when i.service='tow' then 'tow' else 'repair' end),'true')<>'false'
                  and exists(select 1 from users d where d.id=i.created_by and d.owner_id=c.id
                    and d.status='active' and d.deleted_at is null and 'driver'=any(d.roles))))
                and not exists(select 1 from performer_blocks b where b.client_id=c.id and b.performer_id=u.id)
                and not exists(select 1 from client_prefs cp where cp.client_id=c.id and cp.performer_id=u.id and cp.pref='hide')
            ) as current_authority,
            exists(select 1 from performer_time_reservations other
              where other.performer_id=o.performer_id and other.id<>r.id and other.status='confirmed'
                and other.reserved_span && tstzrange(s.activation_at,s.reserved_until,'[)')) as overlap
          from planned_order_schedules s
          join orders o on o.id=s.order_id and o.status='scheduled'
          join performer_time_reservations r on r.id=s.reservation_id
          where s.activation_at<=$1
            and ($2::timestamptz is null or (s.activation_at,o.id)>($2::timestamptz,$3::uuid))
          order by s.activation_at,o.id limit $4`,[at,cursor?.activationAt??null,cursor?.orderId??null,limit+1]);
        if(!rows.length)return {checkedAt,items:[],next:null,livePaymentVerified:false,releaseEnabled:false};
        // Use the same transaction connection and snapshot for all terms.
        const terms=[await offers.current('client',q,at),await offers.current('performer',q,at),
          await offers.current('privacy',q,at)];
        const items:DueItem[]=[];
        for(const row of rows.slice(0,limit)){
          const [client,performer,privacy]=terms;
          const currentTerms=!!client&&!!performer&&!!privacy&&
            !!await q.one(`select 1 where
              exists(select 1 from consents where user_id=$1 and offer_id=$3)
              and exists(select 1 from consents where user_id=$2 and offer_id=$4)
              and exists(select 1 from consents where user_id=$1 and offer_id=$5)
              and exists(select 1 from consents where user_id=$2 and offer_id=$5)`,
              [row.client_id,row.performer_id,client.id,performer.id,privacy.id]);
          const activationAt=iso(row.activation_at),workStartsAt=iso(row.work_starts_at),reservedUntil=iso(row.reserved_until);
          const decision=scheduledActivationDecision({now:checkedAt,activationAt,workStartsAt,workEndsAt:iso(row.work_ends_at),reservedUntil,
            exactReservation:row.exact_reservation,currentAuthority:row.current_authority,currentTerms,
            verifiedLivePayment:false,performerBusy:await orders.busyWith(q,row.performer_id,row.order_id),
            overlappingReservation:row.overlap,releaseEnabled:false});
          if(decision.mayActivate)throw Error('Dormant due audit cannot authorize release');
          items.push({orderId:row.order_id,activationAt,workStartsAt,reservedUntil,...decision});
        }
        const last=items[items.length-1];
        return {checkedAt,items,next:rows.length>limit&&last?{activationAt:last.activationAt,orderId:last.orderId}:null,
          livePaymentVerified:false,releaseEnabled:false};
      });
    }
  };
}
