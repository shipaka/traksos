// P5-10: physical stock of ONE organization and ONE internal SKU.
// No supplier quantities, pricing, accounting valuation or automatic purchase.
// Caller must authorize the actor, organization, SKU, vehicle and references
// inside the same transaction, and assign event time and sequence on server.
export type StockScope={organizationId:string;skuId:string};
type Base={id:string;actorId:string;atMs:number;quantity:number;reason:string};
export type StockEvent=Base&(
  |{kind:'received';receiptRef:string}
  |{kind:'reserved';reservationId:string;vehicleId:string;demandRef:string}
  |{kind:'released';reservationId:string}
  |{kind:'issued';reservationId:string;issueId:string}
  |{kind:'returned';issueId:string;condition:'serviceable'|'quarantine'}
  |{kind:'supplier_returned';stockReceiptEventId:string;returnRef:string}
  |{kind:'written_off';source:'available'|'quarantine'}
  |{kind:'counted';countedOnHand:number;countedQuarantine:number;inventoryRef:string}
);
type Reservation={id:string;vehicleId:string;demandRef:string;remaining:number;issued:number;released:number};
type Issue={id:string;reservationId:string;vehicleId:string;quantity:number;returned:number};
export class StockHistoryError extends Error{
  constructor(public readonly code:string){super(code);}
}
const fail=(code:string):never=>{throw new StockHistoryError(code);};
const text=(v:unknown):v is string=>typeof v==='string'&&v.trim().length>0;
const uint=(v:number)=>Number.isSafeInteger(v)&&v>=0;
const sum=(a:number,b:number)=>{const n=a+b;if(!uint(n))fail('invalid_stock_balance');return n;};
const maxEvents=10000;
export function projectFleetOwnStock(scope:StockScope,events:readonly StockEvent[],asOfMs:number){
  if(!text(scope.organizationId)||!text(scope.skuId)||!uint(asOfMs)||events.length>maxEvents)fail('invalid_stock_scope');
  let onHand=0,quarantine=0,reserved=0,previous=-1,initialized=false;
  const seen=new Set<string>(),reservations=new Map<string,Reservation>(),issues=new Map<string,Issue>();
  // One receipt reference is one SKU movement. A split receipt must have
  // separate canonical receipt-line IDs, verified by the caller.
  const receipts=new Set<string>(),counts=new Set<string>();
  const receiptBalances=new Map<string,{received:number;returned:number}>(),supplierReturns=new Set<string>();
  const getReservation=(id:string)=>reservations.get(id)??fail('reservation_missing');
  const getIssue=(id:string)=>issues.get(id)??fail('issue_missing');
  for(const e of events){
    if(!text(e.id)||!text(e.actorId)||!text(e.reason)||!uint(e.atMs)||e.atMs<previous||e.atMs>asOfMs||
      !uint(e.quantity)||(e.kind==='counted'?e.quantity!==0:e.quantity===0))fail('invalid_stock_event');
    if(seen.has(e.id))fail('duplicate_stock_event');seen.add(e.id);previous=e.atMs;
    switch(e.kind){
      case 'received':
        if(!text(e.receiptRef)||receipts.has(e.receiptRef))fail('receipt_reused');
        receipts.add(e.receiptRef);receiptBalances.set(e.id,{received:e.quantity,returned:0});onHand=sum(onHand,e.quantity);break;
      case 'reserved':
        if(!initialized)fail('stock_not_initialized');
        if(!text(e.reservationId)||!text(e.vehicleId)||!text(e.demandRef)||reservations.has(e.reservationId))fail('invalid_reservation');
        if(e.quantity>onHand-reserved)fail('insufficient_stock');
        reservations.set(e.reservationId,{id:e.reservationId,vehicleId:e.vehicleId,demandRef:e.demandRef,remaining:e.quantity,issued:0,released:0});
        reserved=sum(reserved,e.quantity);break;
      case 'released':{
        const r=getReservation(e.reservationId);
        if(e.quantity>r.remaining)fail('reservation_exceeded');
        r.remaining-=e.quantity;r.released=sum(r.released,e.quantity);reserved-=e.quantity;break;
      }
      case 'issued':{
        const r=getReservation(e.reservationId);
        if(!text(e.issueId)||issues.has(e.issueId))fail('issue_reused');
        if(e.quantity>r.remaining)fail('reservation_exceeded');
        r.remaining-=e.quantity;r.issued=sum(r.issued,e.quantity);reserved-=e.quantity;onHand-=e.quantity;
        issues.set(e.issueId,{id:e.issueId,reservationId:r.id,vehicleId:r.vehicleId,quantity:e.quantity,returned:0});break;
      }
      case 'returned':{
        const i=getIssue(e.issueId);
        if(e.quantity>i.quantity-i.returned)fail('return_exceeds_issue');
        if(e.condition!=='serviceable'&&e.condition!=='quarantine')fail('invalid_return_condition');
        i.returned=sum(i.returned,e.quantity);
        if(e.condition==='serviceable')onHand=sum(onHand,e.quantity);
        else quarantine=sum(quarantine,e.quantity);
        break;
      }
      case 'supplier_returned':{
        if(!initialized)fail('stock_not_initialized');
        if(!text(e.returnRef)||supplierReturns.has(e.returnRef))fail('supplier_return_reused');
        const receipt=receiptBalances.get(e.stockReceiptEventId);
        if(!receipt)return fail('supplier_receipt_missing');
        if(e.quantity>receipt.received-receipt.returned)fail('supplier_return_exceeds_receipt');
        if(e.quantity>onHand-reserved)fail('insufficient_stock');
        // Aggregate bounds are not proof of identity/custody. The canonical
        // write adapter must verify the exact physical line independently.
        receipt.returned=sum(receipt.returned,e.quantity);
        supplierReturns.add(e.returnRef);onHand-=e.quantity;break;
      }
      case 'written_off':
        if(!initialized)fail('stock_not_initialized');
        if(e.source==='available'){
          if(e.quantity>onHand-reserved)fail('insufficient_stock');
          onHand-=e.quantity;
        }else if(e.source==='quarantine'){
          if(e.quantity>quarantine)fail('insufficient_quarantine');
          quarantine-=e.quantity;
        }else fail('invalid_writeoff_source');
        break;
      case 'counted':
        if(!text(e.inventoryRef)||counts.has(e.inventoryRef)||!uint(e.countedOnHand)||!uint(e.countedQuarantine))
          fail('invalid_inventory_count');
        if(e.countedOnHand<reserved)fail('count_below_reservations');
        counts.add(e.inventoryRef);onHand=e.countedOnHand;quarantine=e.countedQuarantine;initialized=true;break;
      default:fail('unknown_stock_event');
    }
    if(!uint(onHand)||!uint(reserved)||!uint(quarantine)||reserved>onHand)fail('invalid_stock_balance');
  }
  return {...scope,version:events.length,initialized,onHand:initialized?onHand:null,
    reserved:initialized?reserved:null,available:initialized?onHand-reserved:null,
    quarantine:initialized?quarantine:null,lastEventAtMs:previous<0?null:previous,
    reservations:[...reservations.values()].map(r=>({...r})),
    issues:[...issues.values()].map(i=>({...i})),valuation:'not_calculated' as const};
}
