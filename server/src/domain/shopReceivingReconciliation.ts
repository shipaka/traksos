import {z} from 'zod';

// P12-13. Read-only reconciliation of the ORIGINAL shop_orders.items
// snapshot against explicitly verified physical observations. No stock,
// payment, courier or claim state is changed by this projection.
const uuid=z.string().uuid().refine(s=>s===s.toLowerCase());
const label=z.string().min(1).max(120).refine(s=>s===s.trim()&&!/[\p{C}]/u.test(s));
const qty=z.number().int().min(1).max(9999);
const time=z.string().datetime({offset:true}).refine(s=>Number.isFinite(Date.parse(s)));
const refs=z.array(uuid).max(20).refine(a=>new Set(a).size===a.length);
const expectedLine=z.object({
  productId:uuid,name:label,brand:label.nullable().optional(),article:label.nullable().optional(),
  qty:z.number().int().min(1).max(99),
  // These are legacy checkout snapshot fields, not part of reconciliation.
  price:z.number().int().nonnegative(),inStock:z.boolean(),leadDays:z.number().int().nonnegative().optional(),
}).strict();
const orderSchema=z.object({orderId:uuid,items:z.array(expectedLine).min(1).max(200)}).strict();
const observation=z.object({
  lineId:uuid,orderProductId:uuid.nullable(),brand:label.nullable(),article:label.nullable(),
  quantity:qty,condition:z.enum(['intact','damaged','unknown']),
  decision:z.enum(['accepted','held','rejected']),evidenceRefs:refs,
}).strict();
const common={eventId:uuid,orderId:uuid,sequence:z.number().int().min(1).max(200),actorId:uuid,observedAt:time,evidenceRefs:refs};
const batch=z.object({...common,kind:z.literal('batch'),lines:z.array(observation).min(1).max(200)}).strict();
const returned=z.object({...common,kind:z.literal('return'),receiptLineId:uuid,quantity:qty}).strict();
// Closure only states that the authorized receiver explicitly recorded the
// end of expected deliveries. It is not proof of liability, claim acceptance
// or financial finality. No new receipt batch after closure in this version.
const closed=z.object({...common,kind:z.literal('delivery_closed')}).strict();
export const receivingEvent=z.discriminatedUnion('kind',[batch,returned,closed]);
export type ReceivingEvent=z.infer<typeof receivingEvent>;
type Expected=z.infer<typeof expectedLine>;
type Observation=z.infer<typeof observation>;
type Identity='exact'|'different'|'unknown'|'unallocated';
type Receipt={observation:Observation;identity:Identity;returned:number};
const exactIdentity=(e:Expected|undefined,o:Observation):Identity=>{
  if(!e)return 'unallocated';
  if(!e.brand||!e.article||!o.brand||!o.article)return 'unknown';
  return e.brand===o.brand&&e.article===o.article?'exact':'different';
};
export type ReconciliationLine={
  productId:string;name:string;brand:string|null;article:string|null;ordered:number;
  observed:number;exactAccepted:number;acceptedReturned:number;acceptedNet:number;
  held:number;rejected:number;heldRemaining:number;rejectedRemaining:number;differentIdentity:number;unknownIdentity:number;
  damaged:number;unknownCondition:number;returned:number;
  outstanding:number;overage:number;deliveryShortage:number|null;
};
export type ReceivingReconciliation={
  orderId:string;eventCount:number;deliveriesClosed:boolean;lines:ReconciliationLine[];
  unallocated:{observed:number;returned:number;remaining:number};
  hasOpenDiscrepancy:boolean;
  // No automatic claim, warehouse movement, liability or compatibility.
  financialOrStockEffect:'none';
};
function fail(code:string):never{throw new Error('receiving:'+code);}
export function reconcileShopReceiving(order:unknown,events:unknown):ReceivingReconciliation{
  const original=orderSchema.safeParse(order);
  const history=z.array(receivingEvent).max(200).safeParse(events);
  if(!original.success||!history.success)fail('invalid_input');
  const {orderId,items}=original.data;
  const byProduct=new Map(items.map(x=>[x.productId,x]));
  if(byProduct.size!==items.length)fail('duplicate_order_line');
  const ids=new Set<string>(),receipts=new Map<string,Receipt>();
  let deliveriesClosed=false;
  for(let i=0;i<history.data.length;i++){
    const e=history.data[i];
    if(e.orderId!==orderId||e.sequence!==i+1||ids.has(e.eventId))fail('event_scope_or_sequence');
    ids.add(e.eventId);
    if(e.kind==='delivery_closed'){
      if(deliveriesClosed||e.evidenceRefs.length===0)fail('invalid_closure');
      deliveriesClosed=true;continue;
    }
    if(e.kind==='return'){
      const r=receipts.get(e.receiptLineId);
      if(!r||r.returned+e.quantity>r.observation.quantity||e.evidenceRefs.length===0)fail('invalid_return');
      r.returned+=e.quantity;continue;
    }
    if(deliveriesClosed)fail('batch_after_closure');
    for(const o of e.lines){
      if(receipts.has(o.lineId))fail('duplicate_receipt_line');
      const expected=o.orderProductId===null?undefined:byProduct.get(o.orderProductId);
      if(o.orderProductId!==null&&!expected)fail('foreign_order_line');
      const identity=exactIdentity(expected,o);
      // Unknown legacy label, alternative and damaged item cannot count as
      // fulfilled. Even an exact article is not a fitment/safety finding.
      if(o.decision==='accepted'&&(identity!=='exact'||o.condition!=='intact'))fail('unverified_acceptance');
      receipts.set(o.lineId,{observation:o,identity,returned:0});
    }
  }
  const lines=items.map((e):ReconciliationLine=>({
    productId:e.productId,name:e.name,brand:e.brand??null,article:e.article??null,ordered:e.qty,
    observed:0,exactAccepted:0,acceptedReturned:0,acceptedNet:0,
    held:0,rejected:0,heldRemaining:0,rejectedRemaining:0,differentIdentity:0,unknownIdentity:0,
    damaged:0,unknownCondition:0,returned:0,outstanding:0,overage:0,deliveryShortage:null,
  }));
  const counts=new Map(lines.map(x=>[x.productId,x]));
  const unallocated={observed:0,returned:0,remaining:0};
  for(const r of receipts.values()){
    const o=r.observation;
    const line=o.orderProductId===null?undefined:counts.get(o.orderProductId);
    if(!line){unallocated.observed+=o.quantity;unallocated.returned+=r.returned;continue;}
    line.observed+=o.quantity;line.returned+=r.returned;
    if(o.decision==='accepted'){line.exactAccepted+=o.quantity;line.acceptedReturned+=r.returned;}
    else if(o.decision==='held'){line.held+=o.quantity;line.heldRemaining+=o.quantity-r.returned;}
    else{line.rejected+=o.quantity;line.rejectedRemaining+=o.quantity-r.returned;}
    if(r.identity==='different')line.differentIdentity+=o.quantity;
    if(r.identity==='unknown')line.unknownIdentity+=o.quantity;
    if(o.condition==='damaged')line.damaged+=o.quantity;
    if(o.condition==='unknown')line.unknownCondition+=o.quantity;
  }
  for(const l of lines){
    l.acceptedNet=l.exactAccepted-l.acceptedReturned;
    l.outstanding=Math.max(0,l.ordered-l.acceptedNet);
    l.overage=Math.max(0,l.acceptedNet-l.ordered);
    // Closed-delivery shortage is a factual unmatched quantity, never a
    // supplier fault finding. Returns are shown separately in acceptedNet.
    l.deliveryShortage=deliveriesClosed?l.outstanding:null;
  }
  unallocated.remaining=unallocated.observed-unallocated.returned;
  const hasOpenDiscrepancy=unallocated.remaining>0||lines.some(l=>
    l.overage>0||l.heldRemaining>0||l.rejectedRemaining>0||
    l.differentIdentity>0||l.unknownIdentity>0||l.damaged>0||l.unknownCondition>0||
    (deliveriesClosed&&l.outstanding>0));
  return {orderId,eventCount:history.data.length,deliveriesClosed,lines,unallocated,hasOpenDiscrepancy,financialOrStockEffect:'none'};
}
