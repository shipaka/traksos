import type {Db} from '../db/index.ts';
import type {OrdersService} from './orders.ts';
import type {OffersService} from './offers.ts';

type Candidate={id:string;performer_id:string};
type Context={client_id:string;performer_id:string;draft_id:string;reservation_id:string};
const key='traksos:planned-sandbox-start-v1';

/** Isolated sandbox only. At the preparation time assign an already booked
 * order; never claim that the master departed or call a payment/provider. */
export function createPlannedSandboxStart(db:Db,orders:Pick<OrdersService,'busyWith'>,
  offers:Pick<OffersService,'plannedCheckoutTerms'|'current'>,now:()=>Date,sandbox:boolean){
  if(!sandbox||db.driver!=='pg')return null;
  let running:Promise<{started:number}>|null=null;
  return {tick(){
    if(running)return running;
    running=(async()=>{
      const candidates=await db.query<Candidate>(`
        SELECT o.id,o.performer_id FROM planned_order_schedules s
        JOIN orders o ON o.id=s.order_id AND o.status='scheduled'
        WHERE s.activation_at<=$1 AND s.work_starts_at>$1
        AND EXISTS(SELECT 1 FROM performer_time_reservation_events c
          WHERE c.reservation_id=s.reservation_id AND c.actor_id=o.client_id AND c.event_type='planned_sandbox_confirmed'
          AND c.details->>'orderId'=o.id::text)
        ORDER BY s.activation_at,o.id LIMIT 50`,[now()]);
      let started=0;
      for(const row of candidates){
        if(await db.tx(async q=>{
          // Same first row lock as confirmation/ordinary acceptance. A
          // process-local tick guard alone cannot prevent races across workers.
          const p=await q.one('SELECT user_id FROM performer_profiles WHERE user_id=$1 FOR UPDATE',[row.performer_id]);
          if(!p)return false;
          const at=now();
          const c=await q.one<Context>(`
            SELECT o.client_id,o.performer_id,c.details->>'draftId' as draft_id,s.reservation_id
            FROM orders o JOIN planned_order_schedules s ON s.order_id=o.id
            JOIN performer_time_reservations r ON r.id=s.reservation_id
            JOIN planned_order_intents i ON i.id=r.planned_intent_id
            JOIN vehicles v ON v.id=i.vehicle_id AND v.owner_id=o.client_id
            JOIN users own ON own.id=o.client_id AND own.status='active' AND own.deleted_at IS NULL
              AND own.owner_id IS NULL AND 'client'=ANY(own.roles) AND NOT ('driver'=ANY(own.roles))
            JOIN users master ON master.id=o.performer_id AND master.status='active' AND master.deleted_at IS NULL
            JOIN performer_profiles p ON p.user_id=master.id AND p.kind=ANY(master.roles)
              AND p.kind=CASE WHEN i.service='tow' THEN 'tow' ELSE 'master' END
              AND (p.kind='tow' OR i.service=ANY(p.specialties))
            JOIN performer_time_reservation_events c ON c.reservation_id=r.id AND c.actor_id=o.client_id
              AND c.event_type='planned_sandbox_confirmed' AND c.details->>'orderId'=o.id::text
            WHERE o.id=$1 AND o.performer_id=$2 AND o.status='scheduled'
              AND s.activation_at<=$3 AND s.work_starts_at>$3 AND planned_order_schedule_matches(o.id)
              AND (i.created_by=own.id OR (v.driver_id=i.created_by
                AND COALESCE(own.fleet->'allow'->>(CASE WHEN i.service='tow' THEN 'tow' ELSE 'repair' END),'true')<>'false'
                AND EXISTS(SELECT 1 FROM users d WHERE d.id=i.created_by AND d.owner_id=own.id AND d.status='active'
                  AND d.deleted_at IS NULL AND 'driver'=ANY(d.roles))))
              AND NOT EXISTS(SELECT 1 FROM performer_blocks b WHERE b.client_id=own.id AND b.performer_id=master.id)
              AND NOT EXISTS(SELECT 1 FROM client_prefs f WHERE f.client_id=own.id AND f.performer_id=master.id AND f.pref='hide')
              AND NOT EXISTS(SELECT 1 FROM performer_time_reservations other
                WHERE other.performer_id=master.id AND other.id<>r.id AND other.status='confirmed'
                AND other.reserved_span && tstzrange(s.activation_at,s.reserved_until,'[)'))
            FOR UPDATE OF o FOR SHARE OF own,master,i,v`,[row.id,row.performer_id,at]);
          if(!c||!c.draft_id||await orders.busyWith(q,c.performer_id,row.id))return false;
          const terms=await offers.plannedCheckoutTerms(q,c.client_id,c.performer_id,at);
          if(!terms.published||!terms.ownerAccepted||!terms.performerAccepted)return false;
          const documents:Record<string,string>={};
          for(const audience of ['client','performer','privacy']){
            const doc=await offers.current(audience,q,at);
            if(!doc||typeof doc.id!=='string')return false;
            documents[audience]=doc.id;
          }
          if(!await q.one(`SELECT 1 FROM planned_checkout_drafts
             WHERE id=$1 AND reservation_id=$2 AND owner_id=$3 AND snapshot->'documents'=$4::jsonb`,
             [c.draft_id,c.reservation_id,c.client_id,JSON.stringify(documents)]))return false;
          const event=await q.one(`INSERT INTO order_events(order_id,type,data,created_at)
            VALUES($1,'planned_sandbox_started',$2::jsonb,$3) ON CONFLICT DO NOTHING RETURNING id`,
            [row.id,JSON.stringify({source:key}),at]);
          if(!event)return false;
          const updated=await q.one(`UPDATE orders SET status='accepted',accepted_at=$2
            WHERE id=$1 AND status='scheduled' RETURNING id`,[row.id,at]);
          if(!updated)throw Error('Sandbox planned order was not started');
          return true;
        }))started++;
      }
      return {started};
    })().finally(()=>{running=null;});
    return running;
  }};
}
