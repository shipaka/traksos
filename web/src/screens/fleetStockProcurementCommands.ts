import {decodeStock,decodePurchase,type StockScope,type PurchaseScope} from './fleetStockProcurementView.ts';
type Stock=NonNullable<ReturnType<typeof decodeStock>>;
type Purchase=NonNullable<ReturnType<typeof decodePurchase>>;
export type StockKind='received'|'reserved'|'released'|'issued'|'returned'|'written_off'|'counted';
export type PurchaseKind='submitted'|'approved'|'rejected'|'cancelled'|'receipt_linked'|'closed_short';
export type Choice={id:string;label:string};
export type StockChoices={
  receipts:readonly (Choice&{quantity:number})[];
  demands:readonly (Choice&{vehicleId:string;maxQuantity:number})[];
  reservations:readonly (Choice&{remaining:number})[];
  issues:readonly (Choice&{returnable:number})[];
  counts:readonly Choice[];
};
export type ReceiptChoice=Choice&{lineId:string;skuId:string;quantity:number};
export type Command={eventId:string;expectedVersion:number;action:Record<string,unknown>&{kind:string}};
export type StockDraft={kind:StockKind;ref:string;quantity:string;reason:string;source:string;condition:string;counted:string;quarantine:string};
export type PurchaseDraft={kind:PurchaseKind;ref:string;reason:string};
const uuid=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(v);
const uint=(v:unknown):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=0;
const note=(s:string)=>s.trim().length>0&&s.trim().length<=2000;
function integer(s:string,max:number,min=0){
  if(!/^\d{1,10}$/.test(s))return null;
  const n=Number(s);return uint(n)&&n>=min&&n<=max?n:null;
}
export function stockActions(stock:Stock,allowed:readonly StockKind[]):StockKind[]{
  const candidates:StockKind[]=stock.initialized?['received','reserved','released','issued','returned','written_off','counted']:['received','counted'];
  return candidates.filter(k=>allowed.includes(k));
}
export function buildStockCommand(stock:Stock,allowed:readonly StockKind[],draft:StockDraft,choices:StockChoices,eventId:string,operationId:string):Command|null{
  if(!uuid(eventId)||!uuid(operationId)||!stockActions(stock,allowed).includes(draft.kind)||!note(draft.reason)||stock.version>=10000)return null;
  const reason=draft.reason.trim(),quantity=integer(draft.quantity,1000000,1);
  const choice=<T extends Choice>(items:readonly T[])=>uuid(draft.ref)?items.find(x=>x.id===draft.ref):undefined;
  let action:Command['action'];
  switch(draft.kind){
    case 'counted':{
      const c=choice(choices.counts),onHand=integer(draft.counted,1000000000),quarantine=integer(draft.quarantine,1000000000);
      if(!c||onHand===null||quarantine===null||onHand<(stock.reserved??0))return null;
      action={kind:draft.kind,quantity:0,reason,inventoryRef:c.id,countedOnHand:onHand,countedQuarantine:quarantine};break;
    }
    case 'received':{
      const r=choice(choices.receipts);if(!r||quantity===null||quantity!==r.quantity)return null;
      action={kind:draft.kind,quantity,reason,receiptRef:r.id};break;
    }
    case 'reserved':{
      const d=choice(choices.demands);if(!d||!uuid(d.vehicleId)||quantity===null||!uint(d.maxQuantity)||quantity>d.maxQuantity||quantity>(stock.available??0))return null;
      action={kind:draft.kind,quantity,reason,reservationId:operationId,vehicleId:d.vehicleId,demandRef:d.id};break;
    }
    case 'released':case 'issued':{
      const r=choice(choices.reservations);if(!r||quantity===null||!uint(r.remaining)||quantity>r.remaining)return null;
      action={kind:draft.kind,quantity,reason,reservationId:r.id,...(draft.kind==='issued'?{issueId:operationId}:{})};break;
    }
    case 'returned':{
      const i=choice(choices.issues);if(!i||quantity===null||!uint(i.returnable)||quantity>i.returnable||
        !['serviceable','quarantine'].includes(draft.condition))return null;
      action={kind:draft.kind,quantity,reason,issueId:i.id,condition:draft.condition};break;
    }
    case 'written_off':{
      if(!['available','quarantine'].includes(draft.source)||quantity===null||
        quantity>(draft.source==='available'?(stock.available??0):(stock.quarantine??0)))return null;
      action={kind:draft.kind,quantity,reason,source:draft.source};break;
    }
    default:return null;
  }
  return {eventId,expectedVersion:stock.version,action};
}
export function purchaseActions(p:Purchase,allowed:readonly PurchaseKind[]):PurchaseKind[]{
  const candidates:PurchaseKind[]=p.state==='draft'?['submitted','cancelled']:p.state==='submitted'?['approved','rejected','cancelled']:
    p.state==='approved'||p.state==='partially_received'?['receipt_linked','closed_short']:[];
  return candidates.filter(k=>allowed.includes(k));
}
export function buildPurchaseCommand(p:Purchase,allowed:readonly PurchaseKind[],draft:PurchaseDraft,receipts:readonly ReceiptChoice[],eventId:string):Command|null{
  if(!uuid(eventId)||!purchaseActions(p,allowed).includes(draft.kind)||p.version>=1000)return null;
  let action:Command['action'];
  if(draft.kind==='submitted')action={kind:'submitted'};
  else if(draft.kind==='receipt_linked'){
    const r=receipts.find(x=>x.id===draft.ref),l=r&&p.lines.find(l=>l.lineId===r.lineId&&l.skuId===r.skuId);
    if(!r||!l||!uuid(r.id)||!uint(r.quantity)||r.quantity<1||r.quantity>l.remainingQuantity||r.quantity>1000000)return null;
    action={kind:draft.kind,lineId:l.lineId,stockEventId:r.id,quantity:r.quantity};
  }else{
    if(!note(draft.reason))return null;
    action=draft.kind==='approved'?{kind:'approved',basis:draft.reason.trim()}:{kind:draft.kind,reason:draft.reason.trim()};
  }
  return {eventId,expectedVersion:p.version,action};
}
export function verifyStockAck(raw:unknown,s:StockScope,c:Command){
  const decoded=decodeStock(raw,s);
  return !!decoded&&decoded.version>=c.expectedVersion+1&&typeof raw==='object'&&raw!==null&&
    'eventId' in raw&&raw.eventId===c.eventId;
}
export function verifyPurchaseAck(raw:unknown,s:PurchaseScope,c:Command){
  const decoded=decodePurchase(raw,s);
  return !!decoded&&decoded.version>=c.expectedVersion+1&&typeof raw==='object'&&raw!==null&&
    'eventId' in raw&&raw.eventId===c.eventId;
}
