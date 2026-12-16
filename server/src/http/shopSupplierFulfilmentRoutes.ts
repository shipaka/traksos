import {createHash} from 'node:crypto';
import {z} from 'zod';
import type {Db} from '../db/index.ts';
import {bad,conflict,notFound,parse,type Router,type AuthedCtx} from './router.ts';

const uuid=z.string().uuid();
const code=z.string().regex(/^[a-z][a-z0-9_-]{1,39}$/);
const stage=z.enum(['submitted','confirmed','assembled','transfer_started','ready','picked_up','delivered','cancelled']);
type Stage=z.infer<typeof stage>;
const reason=z.enum(['supplier','buyer','platform','unknown']);
const actualTime=z.string().datetime({offset:true});
const note=z.string().trim().min(3).max(500);
const create=z.object({attemptId:uuid,productId:uuid,supplierCode:code,qty:z.number().int().min(1).max(99),
  externalRef:z.string().trim().min(1).max(150).nullable().optional(),
  submittedAt:actualTime,sourceNote:note}).strict();
const event=z.object({eventId:uuid,stage:stage.exclude(['submitted']),occurredAt:actualTime,
  sourceNote:note,cancelReason:reason.nullable().optional()}).strict();
const fields='id,shop_order_id as "shopOrderId",product_id as "productId",supplier_code as "supplierCode",qty,external_ref as "externalRef",created_at as "createdAt"';
const eventFields='id,attempt_id as "attemptId",stage,occurred_at as "occurredAt",source_note as "sourceNote",cancel_reason as "cancelReason",recorded_at as "recordedAt"';
const hash=(v:unknown)=>createHash('sha256').update(JSON.stringify(v)).digest('hex');
function instant(value:string){
  const time=new Date(value);
  if(!Number.isFinite(time.getTime())||time.getTime()>Date.now())throw bad('bad_actual_time','Укажите фактическое время, не в будущем');
  return time.toISOString();
}
// Optional unobserved assembly/transfer stages may be skipped. Never
// synthesize their timestamps. Ready requires explicit supplier confirmation.
const next:Record<Stage,readonly Stage[]>={
 submitted:['confirmed','cancelled'],confirmed:['assembled','transfer_started','ready','cancelled'],
 assembled:['transfer_started','ready','cancelled'],transfer_started:['ready','cancelled'],
 ready:['picked_up','cancelled'],picked_up:['delivered'],delivered:[],cancelled:[],
};
export function registerShopSupplierFulfilmentRoutes(r:Router,db:Db){
  const prefix='/api/admin/shop';
  r.get(prefix+'/orders/:id/supplier-attempts',['admin'],async(c:AuthedCtx)=>{
    const orderId=parse(uuid,c.params.id);
    if(!await db.one('select id from shop_orders where id=$1',[orderId]))throw notFound('Заказ не найден');
    const attempts=await db.query<{id:string}>(`select ${fields} from shop_supplier_attempts where shop_order_id=$1 order by created_at desc,id limit 201`,[orderId]);
    const items=attempts.slice(0,200);
    const events=items.length?await db.query(`select ${eventFields} from shop_supplier_attempt_events
      where attempt_id=any($1::uuid[]) order by occurred_at,id`,[items.map(x=>x.id)]):[];
    return {items,events,truncated:attempts.length>200,automaticOrders:false};
  });
  r.post(prefix+'/orders/:id/supplier-attempts',['admin'],async(c:AuthedCtx)=>{
    const orderId=parse(uuid,c.params.id).toLowerCase(),b=parse(create,c.body);
    const productId=b.productId.toLowerCase(),at=instant(b.submittedAt);
    const digest=hash({orderId,productId,supplierCode:b.supplierCode,qty:b.qty,externalRef:b.externalRef??null,at,sourceNote:b.sourceNote});
    return db.tx(async q=>{
      const order=await q.one<{items:{productId:string;qty:number}[];status:string}>('select items,status from shop_orders where id=$1 for update',[orderId]);
      if(!order)throw notFound('Заказ не найден');
      const old=await q.one<{request_hash:string}>('select request_hash from shop_supplier_attempts where id=$1',[b.attemptId]);
      if(old){
        if(old.request_hash!==digest)throw conflict('attempt_conflict','Ключ закупки уже использован');
        return q.one(`select ${fields} from shop_supplier_attempts where id=$1`,[b.attemptId]);
      }
      if(['cancelled','done'].includes(order.status))throw conflict('shop_order_closed','Клиентский заказ закрыт');
      const line=order.items.find(i=>i.productId===productId);
      if(!line||b.qty>line.qty)throw bad('bad_supplier_line','Количество превышает строку клиентского заказа');
      if(!await q.one('select code from shop_suppliers where code=$1',[b.supplierCode]))throw bad('unknown_supplier','Поставщик не зарегистрирован');
      // Cancelled attempts do not reserve quantity. Active and fulfilled ones
      // do: a parallel attempt must not silently duplicate the same line.
      const assigned=await q.one<{qty:string}>(`select coalesce(sum(a.qty),0)::text as qty from shop_supplier_attempts a
        where a.shop_order_id=$1 and a.product_id=$2 and not exists(
          select 1 from shop_supplier_attempt_events e where e.attempt_id=a.id and e.stage='cancelled')`,[orderId,productId]);
      if(Number(assigned?.qty??0)+b.qty>line.qty)throw conflict('supplier_qty_allocated','Количество уже распределено по попыткам закупки');
      const row=await q.one(`insert into shop_supplier_attempts(id,shop_order_id,product_id,supplier_code,qty,external_ref,request_hash)
        values($1,$2,$3,$4,$5,$6,$7) on conflict(id) do nothing returning ${fields}`,
        [b.attemptId,orderId,productId,b.supplierCode,b.qty,b.externalRef??null,digest]);
      if(!row)throw conflict('attempt_conflict','Ключ закупки уже использован');
      await q.query(`insert into shop_supplier_attempt_events(id,attempt_id,stage,occurred_at,source_note,request_hash)
        values($1,$1,'submitted',$2,$3,$4)`,[b.attemptId,at,b.sourceNote,digest]);
      await q.query('insert into audit_log(actor_id,action,target,data) values($1,$2,$3,$4)',
        [c.user.id,'shop.supplier_attempt',orderId,{attemptId:b.attemptId,supplierCode:b.supplierCode}]);
      return row;
    });
  });
  r.post(prefix+'/supplier-attempts/:id/events',['admin'],async(c:AuthedCtx)=>{
    const id=parse(uuid,c.params.id).toLowerCase(),b=parse(event,c.body),at=instant(b.occurredAt);
    if((b.stage==='cancelled')!==!!b.cancelReason)throw bad('bad_cancel_reason','Причина обязательна только для отмены');
    const digest=hash({id,stage:b.stage,at,sourceNote:b.sourceNote,cancelReason:b.cancelReason??null});
    return db.tx(async q=>{
      // Lock parent order first, same order as allocation. Cancellation frees
      // quantity atomically for a later alternative supplier attempt.
      const parent=await q.one<{shop_order_id:string}>('select shop_order_id from shop_supplier_attempts where id=$1',[id]);
      if(!parent)throw notFound('Попытка закупки не найдена');
      await q.one('select id from shop_orders where id=$1 for update',[parent.shop_order_id]);
      await q.one('select id from shop_supplier_attempts where id=$1 for update',[id]);
      const old=await q.one<{request_hash:string}>('select request_hash from shop_supplier_attempt_events where id=$1',[b.eventId]);
      if(old){
        if(old.request_hash!==digest)throw conflict('event_conflict','Ключ события уже использован');
        return q.one(`select ${eventFields} from shop_supplier_attempt_events where id=$1`,[b.eventId]);
      }
      const previous=await q.query<{stage:Stage;occurred_at:Date|string}>(
        'select stage,occurred_at from shop_supplier_attempt_events where attempt_id=$1',[id]);
      const seen=new Set(previous.map(e=>e.stage));
      const last=(['cancelled','delivered','picked_up','ready','transfer_started','assembled','confirmed','submitted'] as const).find(s=>seen.has(s));
      if(!last||!next[last].includes(b.stage))throw conflict('bad_supplier_stage','Недопустимый переход этапа закупки');
      if(previous.some(e=>new Date(e.occurred_at).getTime()>Date.parse(at)))throw bad('bad_event_order','Дата этапа раньше предыдущего');
      const row=await q.one(`insert into shop_supplier_attempt_events(id,attempt_id,stage,occurred_at,source_note,cancel_reason,request_hash)
        values($1,$2,$3,$4,$5,$6,$7) on conflict do nothing returning ${eventFields}`,
        [b.eventId,id,b.stage,at,b.sourceNote,b.cancelReason??null,digest]);
      if(!row)throw conflict('event_conflict','Событие уже записано');
      await q.query('insert into audit_log(actor_id,action,target,data) values($1,$2,$3,$4)',
        [c.user.id,'shop.supplier_event',id,{eventId:b.eventId,stage:b.stage}]);
      return row;
    });
  });
  r.get(prefix+'/suppliers/:code/fulfilment',['admin'],async(c:AuthedCtx)=>{
    const supplier=parse(code,c.params.code);
    if(!await db.one('select code from shop_suppliers where code=$1',[supplier]))throw notFound('Поставщик не найден');
    // Count attempts, not customer orders or individual units. The sample
    // excludes pending and non-supplier cancellations from reliability.
    const stats=await db.one<any>(`with attempts as (
      select a.id,
        max(e.occurred_at) filter(where e.stage='submitted') as submitted,
        max(e.occurred_at) filter(where e.stage='confirmed') as confirmed,
        max(e.occurred_at) filter(where e.stage='assembled') as assembled,
        max(e.occurred_at) filter(where e.stage='transfer_started') as transfer,
        max(e.occurred_at) filter(where e.stage='ready') as ready,
        max(e.occurred_at) filter(where e.stage='picked_up') as picked,
        max(e.occurred_at) filter(where e.stage='delivered') as delivered,
        max(e.cancel_reason) as cancellation
      from shop_supplier_attempts a join shop_supplier_attempt_events e on e.attempt_id=a.id
      where a.supplier_code=$1 group by a.id
    ) select count(*)::int as total,
      count(*) filter(where ready is not null)::int as ready,
      count(*) filter(where cancellation='supplier' and ready is null)::int as "supplierFailed",
      count(*) filter(where cancellation='supplier')::int as "supplierCancelled",
      count(*) filter(where cancellation='buyer')::int as "buyerCancelled",
      count(*) filter(where cancellation='platform')::int as "platformCancelled",
      count(*) filter(where cancellation='unknown')::int as "unknownCancelled",
      count(*) filter(where cancellation is null and ready is null)::int as pending,
      count(*) filter(where confirmed is not null)::int as "confirmationSamples",
      avg(extract(epoch from confirmed-submitted)/60)::float8 as "confirmationMinutes",
      count(*) filter(where assembled is not null)::int as "assemblySamples",
      avg(extract(epoch from assembled-confirmed)/60)::float8 as "assemblyMinutes",
      count(*) filter(where transfer is not null and ready is not null)::int as "transferSamples",
      avg(extract(epoch from ready-transfer)/60)::float8 as "transferMinutes",
      count(*) filter(where ready is not null)::int as "readySamples",
      avg(extract(epoch from ready-submitted)/60)::float8 as "readyMinutes",
      count(*) filter(where picked is not null)::int as "pickupSamples",
      avg(extract(epoch from picked-ready)/60)::float8 as "pickupMinutes",
      count(*) filter(where delivered is not null)::int as "deliverySamples",
      avg(extract(epoch from delivered-picked)/60)::float8 as "deliveryMinutes"
      from attempts`,[supplier]);
    const sample=stats.ready+stats.supplierFailed;
    return {supplierCode:supplier,...stats,reliabilitySample:sample,readyRatePct:sample?Math.round(stats.ready/sample*10000)/100:null,
      period:'all_recorded_attempts',unit:'minutes',automaticOrders:false,forecast:false};
  });
}
