import {z} from 'zod';
import type {Queryable} from '../db/index.ts';
import {conflict} from '../http/router.ts';
import {receivingDigest,type ShopReceivingStore} from './shopReceivingStore.ts';
import type {stockReturnPairInput} from './shopStockReturnComposition.ts';
type Input=z.infer<typeof stockReturnPairInput>;
type Observation=NonNullable<Awaited<ReturnType<ShopReceivingStore['inspectStockedReturn']>>>;
const id=z.string().uuid().refine(v=>v===v.toLowerCase());
const source=z.object({kind:z.literal('received'),receiptRef:id,
  quantity:z.number().int().min(1).max(9999),reason:z.string().min(1).max(2000)}).strict();
const rowSchema=z.object({sequence:z.number().int().min(1).max(10000),event_id:id,actor_id:id,
  at_ms:z.string().regex(/^(0|[1-9][0-9]{0,15})$/).refine(v=>Number.isSafeInteger(Number(v))),payload:z.unknown()}).strict();

export async function inspectStock(q:Queryable,input:Input,actorId:string,observation:Observation){
  const s=input.scope,c=input.stock;
  const rows=await q.query(`select sequence,event_id,actor_id,at_ms::text as at_ms,payload
    from fleet_own_stock_events where organization_id=$1 and sku_id=$2 and event_id in ($3,$4)
    order by sequence limit 3 for share`,[s.organizationId,s.skuId,c.action.stockReceiptEventId,c.eventId]);
  const p=z.array(rowSchema).length(2).safeParse(rows);
  if(!p.success)return null;
  const [original,returned]=p.data;
  const received=source.safeParse(original.payload);
  if(!received.success||original.event_id!==c.action.stockReceiptEventId||
    returned.event_id!==c.eventId||returned.actor_id!==actorId||returned.sequence!==c.expectedVersion+1||
    original.sequence>=returned.sequence||Number(original.at_ms)>Number(returned.at_ms)||
    received.data.quantity!==observation.observedQuantity||
    receivingDigest(returned.payload)!==receivingDigest(c.action))return null;
  // Canonical source authority must have serialized this reference across all
  // writers. The query detects inconsistent duplicates but is not a lock.
  const refs=await q.query<{organization_id:string;sku_id:string;event_id:string}>(`
    select organization_id,sku_id,event_id from fleet_own_stock_events
    where payload->>'kind'='supplier_returned' and payload->>'returnRef'=$1 limit 2`,[c.action.returnRef]);
  if(refs.length!==1||refs[0].organization_id!==s.organizationId||
    refs[0].sku_id!==s.skuId||refs[0].event_id!==c.eventId)return null;
  return {original,returned};
}

export function stockReturnPairDigest(input:Input,observed:Observation,stock:NonNullable<Awaited<ReturnType<typeof inspectStock>>>){
  return receivingDigest({format:'shop-stock-return-pair-v1',requestDigest:receivingDigest(input),observed,stock});
}
// Only after both existing writers finish, inside their still-open transaction.
export async function sealStockReturnPair(q:Queryable,input:Input,observed:Observation){
  if(observed.orderId!==input.receiving.orderId||observed.returnEventId!==input.receiving.requestId||
    observed.receivingVersion!==input.receiving.expectedVersion||observed.requestHash!==receivingDigest(input.receiving)||
    observed.requestedQuantity!==input.stock.action.quantity)throw conflict('supplier_return_pair_incomplete');
  const stock=await inspectStock(q,input,observed.actorId,observed);
  if(!stock)throw conflict('supplier_return_pair_incomplete');
  const digest=stockReturnPairDigest(input,observed,stock);
  const rows=await q.query<{stock_return_pair_digest:string}>(`update shop_receiving_events
    set stock_return_pair_state='sealed',stock_return_pair_digest=$1
    where order_id=$2 and event_id=$3 and sequence=$4 and actor_id=$5 and legal_scope=$6
      and authority_revision=$7 and request_hash=$8 and event_hash=$9 and attestation_id=$10
      and snapshot_hash=$11 and stock_return_pair_state='pending' and stock_return_pair_digest is null
    returning stock_return_pair_digest`,[digest,observed.orderId,observed.returnEventId,observed.receivingVersion+1,
      observed.actorId,observed.legalScope,observed.authorityRevision,observed.requestHash,observed.returnEventHash,
      observed.returnAttestationId,observed.snapshotHash]);
  if(rows.length!==1||rows[0].stock_return_pair_digest!==digest)throw conflict('supplier_return_pair_incomplete');
  if(!await hasStockReturnSeal(q,observed,digest))throw conflict('supplier_return_pair_incomplete');
}
export async function hasStockReturnSeal(q:Queryable,observed:Observation,digest:string){
  const row=await q.one<{stock_return_pair_state:string;stock_return_pair_digest:string}>(`
    select stock_return_pair_state,stock_return_pair_digest from shop_receiving_events
    where order_id=$1 and event_id=$2 and sequence=$3 and actor_id=$4 and request_hash=$5 and event_hash=$6
      and legal_scope=$7 and authority_revision=$8 and attestation_id=$9 and snapshot_hash=$10 for share`,
    [observed.orderId,observed.returnEventId,observed.receivingVersion+1,observed.actorId,
      observed.requestHash,observed.returnEventHash,observed.legalScope,observed.authorityRevision,
      observed.returnAttestationId,observed.snapshotHash]);
  return row?.stock_return_pair_state==='sealed'&&row.stock_return_pair_digest===digest;
}
