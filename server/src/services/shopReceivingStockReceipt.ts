import {z} from 'zod';
import type {Queryable} from '../db/index.ts';
import {bad,conflict,forbidden,type AuthUser} from '../http/router.ts';
import {receivingEvent,reconcileShopReceiving,type ReceivingEvent} from '../domain/shopReceivingReconciliation.ts';
import {receivingDigest} from './shopReceivingStore.ts';

// Structural compatibility with the EXISTING FleetOwnStockStore received
// action on fleet technical union fb7a35e3. No new stock event writer.
const uuid=z.string().uuid().refine(s=>s===s.toLowerCase());
const key=z.string().regex(/^[A-Za-z0-9._:-]{1,128}$/);
const hash=z.string().regex(/^[0-9a-f]{64}$/);
const scopeSchema=z.object({organizationId:uuid,skuId:uuid}).strict();
const actionSchema=z.object({kind:z.literal('received'),receiptRef:uuid,quantity:z.number().int().min(1).max(9999),
  reason:z.string().min(1).max(2000)}).strict();
type Scope=z.infer<typeof scopeSchema>;
type Action=z.infer<typeof actionSchema>;
const proofSchema=z.object({
  organizationId:uuid,skuId:uuid,receiptRef:uuid,actorId:uuid,quantity:z.number().int().min(1).max(9999),
  orderId:uuid,clientId:uuid,legalScope:key,snapshotHash:hash,
  eventId:uuid,eventHash:hash,receiptLineId:uuid,productId:uuid,attestationId:uuid,
  // Independent custody, SKU mapping, authorized procurement/receipt and
  // exclusive source allocation must be established by the canonical host.
  verified:z.literal(true),
}).strict();
export type ReceivingStockProof=z.infer<typeof proofSchema>;
export type ReceivingStockAuthority=(q:Queryable,actor:AuthUser,input:Readonly<Scope&{
  receiptRef:string;quantity:number;
}>)=>Promise<unknown>;

type Order={id:string;client_id:string;created_by:string;vehicle_id:string|null;status:string;created_at:Date|string;items:unknown};
type HistoryRow={sequence:number;event_id:string;actor_id:string;legal_scope:string;snapshot_hash:string;event_hash:string;
  payload:unknown;attestation_id:string};
export function exactReceivingStockProof(raw:unknown,actorId:string,scope:Scope,action:Action):ReceivingStockProof|null{
  const p=proofSchema.safeParse(raw);
  if(!p.success)return null;
  const v=p.data;
  return v.actorId===actorId&&v.organizationId===scope.organizationId&&v.skuId===scope.skuId&&
    v.receiptRef===action.receiptRef&&v.quantity===action.quantity?v:null;
}
export function verifyReceivingStockSource(order:Order,rows:HistoryRow[],proof:ReceivingStockProof){
  if(order.id!==proof.orderId||order.client_id!==proof.clientId||!['ready','shipped','done'].includes(order.status)||
    rows.length>200)throw conflict('receiving_source_changed','Исходный заказ недоступен для приходования');
  const snapshotHash=receivingDigest({orderId:order.id,clientId:order.client_id,createdBy:order.created_by,
    vehicleId:order.vehicle_id,createdAt:new Date(order.created_at).toISOString(),items:order.items});
  if(snapshotHash!==proof.snapshotHash)throw conflict('receiving_source_changed','Снимок заказа изменился');
  const events:ReceivingEvent[]=[];
  for(const [i,row] of rows.entries()){
    const parsed=receivingEvent.safeParse(row.payload);
    if(!parsed.success||row.sequence!==i+1||parsed.data.sequence!==row.sequence||
      parsed.data.eventId!==row.event_id||parsed.data.actorId!==row.actor_id||parsed.data.orderId!==order.id||
      row.legal_scope!==proof.legalScope||row.snapshot_hash!==snapshotHash||
      !uuid.safeParse(row.attestation_id).success||receivingDigest(parsed.data)!==row.event_hash)
      throw conflict('receiving_source_changed','История приёмки изменилась');
    events.push(parsed.data);
  }
  let report:ReturnType<typeof reconcileShopReceiving>;
  try{report=reconcileShopReceiving({orderId:order.id,items:order.items},events);}
  catch{throw conflict('receiving_source_changed','История приёмки не согласуется с заказом');}
  const index=events.findIndex(e=>e.eventId===proof.eventId);
  const event=events[index],row=rows[index];
  if(!event||!row||event.kind!=='batch'||row.event_hash!==proof.eventHash||row.attestation_id!==proof.attestationId)
    throw conflict('receiving_source_missing','Подтверждённая партия не найдена');
  const line=event.lines.find(l=>l.lineId===proof.receiptLineId);
  const expected=report.lines.find(l=>l.productId===proof.productId);
  if(!line||!expected||line.orderProductId!==proof.productId||line.decision!=='accepted'||line.condition!=='intact'||
    !line.brand||!line.article||line.brand!==expected.brand||line.article!==expected.article||
    line.quantity!==proof.quantity||expected.exactAccepted>expected.ordered||
    events.some(e=>e.kind==='return'&&e.receiptLineId===line.lineId))
    throw conflict('receiving_stock_not_eligible','Строка требует отдельного складского разбирательства');
  return {orderId:order.id,eventId:event.eventId,receiptLineId:line.lineId,quantity:line.quantity};
}

// Call ONLY from the current canonical OwnStockAuthorization.write, AFTER
// its organization lock and ordinary live session, stock and SKU ACL checks.
// The trusted authority must bind one globally unique immutable receiptRef
// to one exact physical receiving line, and serialize its use across ALL
// stock receipt entry points. No network calls/second transaction.
// The cross-stream query below is defense in depth, NOT global uniqueness
// enforcement in the absence of that common canonical allocation lock.
export async function assertReceivingStockReceipt(q:Queryable,actor:AuthUser,scopeInput:unknown,actionInput:unknown,
  authority:ReceivingStockAuthority){
  const s=scopeSchema.safeParse(scopeInput),a=actionSchema.safeParse(actionInput);
  if(!s.success||!a.success)throw bad('invalid_receiving_stock_action','Некорректное приходование');
  if(actor.status!=='active'||!uuid.safeParse(actor.id).success)throw forbidden();
  const proof=exactReceivingStockProof(await authority(q,actor,{...s.data,receiptRef:a.data.receiptRef,quantity:a.data.quantity}),
    actor.id,s.data,a.data);
  if(!proof)throw forbidden('Нет подтверждённого основания приходования');
  const order=await q.one<Order>(`select id,client_id,created_by,vehicle_id,status,created_at,items
    from shop_orders where id=$1 for update`,[proof.orderId]);
  if(!order)throw forbidden('Исходный заказ недоступен');
  const rows=await q.query<HistoryRow>(`select sequence,event_id,actor_id,legal_scope,snapshot_hash,event_hash,payload,attestation_id
    from shop_receiving_events where order_id=$1 order by sequence limit 201`,[proof.orderId]);
  verifyReceivingStockSource(order,rows,proof);
  const used=await q.query<{organization_id:string;sku_id:string;quantity:unknown}>(`
    select organization_id,sku_id,payload->'quantity' as quantity
    from fleet_own_stock_events where payload->>'kind'='received' and payload->>'receiptRef'=$1
    limit 2`,[proof.receiptRef]);
  if(used.length>1||used.some(r=>r.organization_id!==s.data.organizationId||r.sku_id!==s.data.skuId||r.quantity!==a.data.quantity))
    throw conflict('receiving_stock_ref_reused','Приходная ссылка уже связана с другим движением');
  // Same stream replay is left to canonical CAS + eventId + receiptRef
  // checks. This function never inserts stock, reserves, issues or pays.
  return {receiptRef:proof.receiptRef,sourceLineId:proof.receiptLineId,quantity:proof.quantity};
}
