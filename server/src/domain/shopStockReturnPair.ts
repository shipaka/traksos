import {z} from 'zod';
import {planSupplierReturn,type SupplierReturnContext} from './shopSupplierReturn.ts';

const id=z.string().uuid().refine(v=>v===v.toLowerCase());
const key=z.string().regex(/^[A-Za-z0-9._:-]{1,128}$/);
const hash=z.string().regex(/^[0-9a-f]{64}$/);
const qty=z.number().int().min(1).max(9999);
const scope=z.object({organizationId:id,skuId:id}).strict();
const action=z.object({kind:z.literal('supplier_returned'),stockReceiptEventId:id,returnRef:id,
  quantity:qty,reason:z.string().min(1).max(2000).refine(v=>v===v.trim())}).strict();
const command=z.object({eventId:id,expectedVersion:z.number().int().min(1).max(9999),action}).strict();
const custodyFields=z.object({custody:z.literal('stocked'),organizationId:id,skuId:id,stockReceiptRef:id,
  stockEventId:id,stockVersion:z.number().int().min(1).max(10000),procurement:z.literal('not_linked')});
// Independent evidence must be issued by the canonical host, not derived
// from the request or from aggregate SKU balances. This is a preflight only.
const binding=z.object({verified:z.literal(true),organizationId:id,skuId:id,actorId:id,orderId:id,
  clientId:id,legalScope:key,authorityRevision:key,receiptLineId:id,sourceEventId:id,sourceEventHash:hash,
  sourceAttestationId:id,stockReceiptRef:id,stockReceiptEventId:id,stockReturnEventId:id,returnRef:id,
  receivingReturnEventId:id,receivingReturnEventHash:hash,receivingVersion:z.number().int().min(1).max(199),
  stockVersion:z.number().int().min(1).max(9999),quantity:qty,stockReason:z.string().min(1).max(2000).refine(v=>v===v.trim()),procurement:z.literal('not_linked')}).strict();
export type StockReturnPairBinding=z.infer<typeof binding>;

// Both observations must subsequently be appended in one canonical PG
// transaction under shared locks. A successful result grants no ACL,
// proves no physical handback by itself, and performs no stock mutation.
export function matchStockReturnPair(context:SupplierReturnContext,rawCustody:unknown,
  rawScope:unknown,rawCommand:unknown,rawBinding:unknown):StockReturnPairBinding|null{
  const s=scope.safeParse(rawScope),c=command.safeParse(rawCommand),b=binding.safeParse(rawBinding);
  if(!s.success||!c.success||!b.success)return null;
  const plan=planSupplierReturn(context,rawCustody);
  if(plan.status!=='requires_stock_movement'||plan.maximum===null||plan.requiresProcurementReview)return null;
  const p=custodyFields.safeParse(rawCustody);
  if(!p.success)return null;
  const x=p.data,a=c.data.action,v=b.data;
  if(x.organizationId!==s.data.organizationId||x.skuId!==s.data.skuId||
    x.stockEventId!==a.stockReceiptEventId||x.stockVersion!==c.data.expectedVersion||
    a.quantity!==context.requestedQuantity||a.quantity>plan.maximum||
    c.data.eventId===a.stockReceiptEventId)return null;
  const expected:StockReturnPairBinding={verified:true,...s.data,actorId:context.actorId,
    orderId:context.orderId,clientId:context.clientId,legalScope:context.legalScope,
    authorityRevision:context.authorityRevision,receiptLineId:context.receiptLineId,
    sourceEventId:context.sourceEventId,sourceEventHash:context.sourceEventHash,
    sourceAttestationId:context.sourceAttestationId,stockReceiptRef:x.stockReceiptRef,
    stockReceiptEventId:a.stockReceiptEventId,stockReturnEventId:c.data.eventId,returnRef:a.returnRef,
    receivingReturnEventId:context.returnEventId,receivingReturnEventHash:context.returnEventHash,
    receivingVersion:context.receivingVersion,stockVersion:c.data.expectedVersion,
    quantity:a.quantity,stockReason:a.reason,procurement:'not_linked'};
  return Object.entries(expected).every(([k,value])=>v[k as keyof StockReturnPairBinding]===value)?v:null;
}
