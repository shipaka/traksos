// Internal procurement approval, not a supplier order, payment or stock movement.
export type ProcurementScope={organizationId:string;requestId:string};
export type PurchaseLine={lineId:string;skuId:string;quantity:number;unitPriceKopecks:number;demandRef:string};
type Base={id:string;actorId:string;atMs:number};
export type ProcurementEvent=Base&(
  |{kind:'drafted'|'revised';lines:readonly PurchaseLine[];reason:string}
  |{kind:'submitted'}
  |{kind:'approved';limitKopecks:number;approvedTotalKopecks:number;basis:string}
  |{kind:'rejected'|'cancelled';reason:string}
  |{kind:'receipt_linked';lineId:string;stockEventId:string;quantity:number}
  |{kind:'closed_short';reason:string}
);
type State='draft'|'submitted'|'approved'|'rejected'|'cancelled'|'partially_received'|'received'|'closed_short';
export class ProcurementError extends Error{constructor(public readonly code:string){super(code);}}
const fail=(code:string):never=>{throw new ProcurementError(code);};
const text=(v:unknown):v is string=>typeof v==='string'&&v.trim().length>0;
const uint=(n:number)=>Number.isSafeInteger(n)&&n>=0;
export function validatePurchaseLines(lines:readonly PurchaseLine[]){
  if(!Array.isArray(lines)||lines.length<1||lines.length>100)fail('invalid_purchase_lines');
  const ids=new Set<string>(),skus=new Set<string>();let total=0;
  for(const l of lines){
    if(!text(l.lineId)||!text(l.skuId)||!text(l.demandRef)||!uint(l.quantity)||l.quantity<1||l.quantity>1000000||
      !uint(l.unitPriceKopecks)||l.unitPriceKopecks===0||ids.has(l.lineId)||skus.has(l.skuId))fail('invalid_purchase_line');
    ids.add(l.lineId);skus.add(l.skuId);
    const value=l.quantity*l.unitPriceKopecks;
    if(!uint(value)||!uint(total+value))fail('purchase_amount_overflow');
    total+=value;
  }
  return total;
}
export function projectFleetProcurement(scope:ProcurementScope,events:readonly ProcurementEvent[],now:number){
  if(!text(scope.organizationId)||!text(scope.requestId)||!uint(now)||!events.length||events.length>1000||
    events[0].kind!=='drafted')fail('invalid_purchase_history');
  let state:State='draft',lines:PurchaseLine[]=[],total=0,previous=-1;
  let submittedBy:string|null=null,approvedBy:string|null=null,approvedLimitKopecks:number|null=null,approvedTotalKopecks:number|null=null;
  let shortageReason:string|null=null;
  const seen=new Set<string>(),receiptIds=new Set<string>(),editors=new Set<string>(),received=new Map<string,number>();
  const receipts:{lineId:string;stockEventId:string;quantity:number}[]=[];
  for(const [index,e] of events.entries()){
    if(!text(e.id)||!text(e.actorId)||!uint(e.atMs)||e.atMs<previous||e.atMs>now||seen.has(e.id))fail('invalid_purchase_event');
    seen.add(e.id);previous=e.atMs;
    switch(e.kind){
      case 'drafted':case 'revised':
        if(state!=='draft'||(e.kind==='drafted')!==(index===0)||!text(e.reason))fail('purchase_not_editable');
        total=validatePurchaseLines(e.lines);lines=e.lines.map(l=>({...l}));editors.add(e.actorId);break;
      case 'submitted':
        if(state!=='draft')fail('invalid_purchase_transition');
        submittedBy=e.actorId;state='submitted';break;
      case 'approved':
        if(state!=='submitted'||submittedBy===e.actorId||editors.has(e.actorId)||!text(e.basis))fail('independent_approval_required');
        if(!uint(e.limitKopecks)||!uint(e.approvedTotalKopecks)||e.approvedTotalKopecks!==total||total>e.limitKopecks)
          fail('purchase_limit_exceeded');
        approvedBy=e.actorId;approvedLimitKopecks=e.limitKopecks;approvedTotalKopecks=total;state='approved';break;
      case 'rejected':
        if(state!=='submitted'||!text(e.reason))fail('invalid_purchase_transition');state='rejected';break;
      case 'cancelled':
        if((state!=='draft'&&state!=='submitted')||!text(e.reason))fail('invalid_purchase_transition');state='cancelled';break;
      case 'receipt_linked':{
        if(state!=='approved'&&state!=='partially_received')fail('purchase_not_receivable');
        const line=lines.find(l=>l.lineId===e.lineId);
        if(!line)return fail('invalid_purchase_receipt');
        if(!text(e.stockEventId)||receiptIds.has(e.stockEventId)||!uint(e.quantity)||e.quantity<1)fail('invalid_purchase_receipt');
        const next=(received.get(e.lineId)??0)+e.quantity;
        if(!uint(next)||next>line.quantity)fail('purchase_overreceipt');
        receiptIds.add(e.stockEventId);received.set(e.lineId,next);
        receipts.push({lineId:e.lineId,stockEventId:e.stockEventId,quantity:e.quantity});
        state=lines.every(l=>received.get(l.lineId)===l.quantity)?'received':'partially_received';break;
      }
      case 'closed_short':
        if((state!=='approved'&&state!=='partially_received')||!text(e.reason))fail('invalid_purchase_transition');
        shortageReason=e.reason;state='closed_short';break;
      default:fail('unknown_purchase_event');
    }
  }
  return {...scope,version:events.length,state,totalKopecks:total,submittedBy,approvedBy,
    approvedLimitKopecks,approvedTotalKopecks,shortageReason,lastEventAtMs:previous,
    lines:lines.map(l=>({...l,receivedQuantity:received.get(l.lineId)??0,remainingQuantity:l.quantity-(received.get(l.lineId)??0)})),
    receipts,supplierOrderCreated:false as const,paymentCreated:false as const,stockMovementCreated:false as const};
}
