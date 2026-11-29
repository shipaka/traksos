import type {Db} from '../db/index.ts';
import {bad,notFound} from '../http/router.ts';
import {readQualityConfirmationFreshness} from './performerQualityReview.ts';

const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const maxPeriodMs=366*86400000;
type CauseRow={id:string;root_order_id:string|null;occurred_at:Date;revision:number|null;
  state:'pending'|'confirmed'|'appealed'|'reversed'|null;severity:string|null;
  performer_at_fault:boolean|null;recorded_at:Date|null};

/** Internal diagnostic snapshot only; never pass completeEvidence=true on the
 * strength of these rows. Unregistered incidents, historical reassignment,
 * chat/photos and reliable-work coverage are not accounted for.
 * Include old registered causes: an old safety issue must not vanish by date.
 */
export async function readPerformerQualitySnapshot(db:Db,performerId:string,input:{
  fromMs:number;throughMs:number;limit?:number
}){
  const limit=input.limit??50;
  if(!uuid.test(performerId)||!Number.isSafeInteger(input.fromMs)||input.fromMs<0||
     !Number.isSafeInteger(input.throughMs)||input.throughMs>253402300799999||
     input.throughMs<=input.fromMs||input.throughMs-input.fromMs>maxPeriodMs||
     !Number.isInteger(limit)||limit<1||limit>50)throw bad('quality_invalid_snapshot');
  return db.tx(async q=>{
    await q.query('set transaction isolation level repeatable read');
    const user=await q.one<{at:Date}>('select now() as at from users where id=$1 and deleted_at is null',[performerId]);
    if(!user)throw notFound();
    if(input.throughMs>user.at.getTime())throw bad('quality_snapshot_future');
    const jobs=await q.one<{count:string}>(
      `select count(*)::text as count from orders where performer_id=$1 and status='completed'
        and completed_at >= $2 and completed_at < $3`,
      [performerId,new Date(input.fromMs),new Date(input.throughMs)]);
    const rows=await q.query<CauseRow>(
      `select c.id,c.root_order_id,c.occurred_at,r.revision,r.state,r.severity,r.performer_at_fault,r.recorded_at
        from performer_quality_causes c
        left join lateral(select revision,state,severity,performer_at_fault,recorded_at
          from performer_quality_revisions where cause_id=c.id order by revision desc limit 1) r on true
        where c.performer_id=$1 order by c.occurred_at desc,c.id limit $2`,[performerId,limit+1]);
    const causes=[];
    for(const row of rows.slice(0,limit)){
      const freshness=row.state==='confirmed'?await readQualityConfirmationFreshness(q,row.id):'not_confirmed';
      causes.push({causeId:row.id,rootOrderId:row.root_order_id,occurredAt:row.occurred_at.toISOString(),
        revision:row.revision,state:row.state,severity:row.severity,performerAtFault:row.performer_at_fault,
        recordedAt:row.recorded_at?.toISOString()??null,freshness});
    }
    return {performerId,observedAt:user.at.toISOString(),
      period:{fromMs:input.fromMs,throughMs:input.throughMs},
      completedOrdersObserved:jobs!.count,causes,truncated:rows.length>limit,
      completeEvidence:false as const,coverage:'registered_causes_and_current_completed_orders_only' as const,
      rankingAvailable:false as const};
  });
}
