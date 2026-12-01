import {z} from 'zod';
import type {ReceivingEvent} from './shopReceivingReconciliation.ts';

const id=z.string().uuid().refine(v=>v===v.toLowerCase());
const key=z.string().regex(/^[A-Za-z0-9._:-]{1,128}$/);
const sha=z.string().regex(/^[0-9a-f]{64}$/);
const units=z.number().int().min(0).max(9999);
const total=z.number().int().min(0).max(Number.MAX_SAFE_INTEGER);
const base=z.object({orderId:id,clientId:id,actorId:id,legalScope:key,authorityRevision:key,
  receiptLineId:id,sourceEventId:id,sourceEventHash:sha,sourceAttestationId:id,
  returnEventId:id,returnEventHash:sha,receivingVersion:z.number().int().min(1).max(199),
  observedQuantity:units.positive(),priorSupplierReturns:units,requestedQuantity:units.positive()}).strict();
export type SupplierReturnContext=z.infer<typeof base>;
const verified=base.extend({verified:z.literal(true)});
const proof=z.discriminatedUnion('custody',[
  verified.extend({custody:z.literal('never_stocked'),outsideStockAvailable:units}).strict(),
  verified.extend({custody:z.literal('stocked'),organizationId:id,skuId:id,stockReceiptRef:id,stockEventId:id,
    stockVersion:z.number().int().min(1).max(10000),stockInitialized:z.boolean(),
    stockOnHand:total,stockReserved:total,stockQuarantine:total,
    // These are independently verified physical allocations of THIS line,
    // not inferred FIFO or quantities copied from aggregate SKU balances.
    lineFree:units,lineReserved:units,lineIssued:units,lineQuarantine:units,lineUnavailable:units,
    procurement:z.enum(['not_linked','linked','unknown']),
  }).strict(),
]);
export type SupplierReturnPlan={
  status:'unknown'|'outside_stock'|'requires_stock_movement'|'insufficient';
  remaining:number;maximum:number|null;canRecordWithoutStockMovement:boolean;
  requiresProcurementReview:boolean;financialEffect:'none';
};
export function planSupplierReturn(context:unknown,raw:unknown):SupplierReturnPlan{
  const c=base.safeParse(context);
  const unknown=(remaining=0):SupplierReturnPlan=>({status:'unknown',remaining,maximum:null,
    canRecordWithoutStockMovement:false,requiresProcurementReview:false,financialEffect:'none'});
  if(!c.success||c.data.priorSupplierReturns>c.data.observedQuantity)return unknown();
  const v=c.data,remaining=v.observedQuantity-v.priorSupplierReturns;
  const p=proof.safeParse(raw);
  if(!p.success||Object.entries(v).some(([k,x])=>p.data[k as keyof SupplierReturnContext]!==x))return unknown(remaining);
  const x=p.data;
  if(x.custody==='never_stocked'){
    // The provider independently proves that the line has NEVER been
    // booked or transferred, and that physical supplier handback is verified.
    if(x.outsideStockAvailable>remaining)return unknown(remaining);
    const maximum=x.outsideStockAvailable,ok=v.requestedQuantity<=maximum;
    return {status:ok?'outside_stock':'insufficient',remaining,maximum,canRecordWithoutStockMovement:ok,
      requiresProcurementReview:false,financialEffect:'none'};
  }
  if(!x.stockInitialized||x.stockReserved>x.stockOnHand||x.procurement==='unknown'||
    x.lineFree+x.lineReserved+x.lineIssued+x.lineQuarantine+x.lineUnavailable!==remaining||
    x.lineReserved>x.stockReserved||x.lineFree+x.lineReserved>x.stockOnHand||x.lineQuarantine>x.stockQuarantine)
    return unknown(remaining);
  const maximum=Math.min(remaining,x.lineFree,x.stockOnHand-x.stockReserved);
  // No canonical supplier-return event currently exists. Even a sufficient
  // ceiling is advisory: never record a posted return or mutate stock here.
  return {status:v.requestedQuantity<=maximum?'requires_stock_movement':'insufficient',remaining,maximum,
    canRecordWithoutStockMovement:false,requiresProcurementReview:x.procurement==='linked',financialEffect:'none'};
}

// Resolve the exact line and previous returns from already validated
// receiving history. Never use a product-level net quantity for a line.
export function supplierReturnLine(history:readonly ReceivingEvent[],event:Extract<ReceivingEvent,{kind:'return'}>){
  let source:Extract<ReceivingEvent,{kind:'batch'}>|null=null;
  let quantity=0,priorSupplierReturns=0;
  for(const e of history){
    if(e.kind==='batch'){
      const l=e.lines.find(x=>x.lineId===event.receiptLineId);
      if(l){if(source)throw Error('duplicate supplier return line');source=e;quantity=l.quantity;}
    }else if(e.kind==='return'&&e.receiptLineId===event.receiptLineId)priorSupplierReturns+=e.quantity;
  }
  if(!source||priorSupplierReturns+event.quantity>quantity)throw Error('invalid supplier return line');
  return {source,observedQuantity:quantity,priorSupplierReturns};
}
