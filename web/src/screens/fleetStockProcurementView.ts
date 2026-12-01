export type StockScope={organizationId:string;skuId:string};
export type PurchaseScope={organizationId:string;requestId:string};
type Scope=StockScope|PurchaseScope;
const rec=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
const uint=(v:unknown):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=0;
const uuid=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(v);
const date=(v:unknown):v is number=>uint(v)&&v<=8640000000000000;
const scopeMatches=(v:unknown,s:Scope)=>rec(v)&&Object.entries(s).every(([k,x])=>v[k]===x);
export function decodeStock(raw:unknown,s:StockScope){
  if(!rec(raw)||!scopeMatches(raw.scope,s)||!rec(raw.stock)||!scopeMatches(raw.stock,s))return null;
  const r=raw.stock;
  if(!uint(r.version)||r.version>10000||typeof r.initialized!=='boolean'||r.valuation!=='not_calculated')return null;
  if(r.initialized){
    if(!uint(r.onHand)||!uint(r.reserved)||!uint(r.available)||!uint(r.quarantine)||r.reserved>r.onHand||r.available!==r.onHand-r.reserved)return null;
  }else if([r.onHand,r.reserved,r.available,r.quarantine].some(x=>x!==null))return null;
  return {version:r.version,initialized:r.initialized,onHand:r.onHand as number|null,reserved:r.reserved as number|null,
    available:r.available as number|null,quarantine:r.quarantine as number|null};
}
export const movementLabels={received:'Приход',reserved:'Резерв',released:'Освобождение резерва',issued:'Выдача',
  returned:'Возврат из ремонта',supplier_returned:'Возврат поставщику',written_off:'Списание',counted:'Инвентаризация'} as const;
export type Movement={sequence:number;kind:keyof typeof movementLabels;quantity:number;atMs:number;reason:string;actorId:string};
export function decodeStockHistory(raw:unknown,s:StockScope,before:number,version:number){
  if(!rec(raw)||!scopeMatches(raw.scope,s)||raw.version!==version||raw.before!==before||
    !Array.isArray(raw.items)||raw.items.length>30||(raw.nextBefore!==null&&!uint(raw.nextBefore)))return null;
  const items:Movement[]=[];let prior=Math.min(before,version+1);
  const seen=new Set<string>();
  for(const row of raw.items){
    if(!rec(row)||!uint(row.sequence)||row.sequence<1||row.sequence!==prior-1||!rec(row.event))return null;
    const e=row.event;
    if(!uuid(e.id)||seen.has(e.id)||!uuid(e.actorId)||!date(e.atMs)||!uint(e.quantity)||
      typeof e.reason!=='string'||!e.reason.trim()||e.reason.length>2000||
      typeof e.kind!=='string'||!Object.hasOwn(movementLabels,e.kind)||(e.kind==='counted'?e.quantity!==0:e.quantity===0))return null;
    seen.add(e.id);prior=row.sequence;
    items.push({sequence:row.sequence,kind:e.kind as Movement['kind'],quantity:e.quantity,atMs:e.atMs,reason:e.reason,actorId:e.actorId});
  }
  if(raw.nextBefore!==null?(items.length!==30||raw.nextBefore!==prior||prior<=1):prior!==1)return null;
  return {items,nextBefore:raw.nextBefore as number|null};
}
export const purchaseLabels={draft:'Черновик',submitted:'На согласовании',approved:'Согласовано',rejected:'Отклонено',
  cancelled:'Отменено',partially_received:'Частично поступило',received:'Поступило полностью',closed_short:'Закрыто с недопоставкой'} as const;
export function decodePurchase(raw:unknown,s:PurchaseScope){
  if(!rec(raw)||!scopeMatches(raw.scope,s)||!rec(raw.request)||!scopeMatches(raw.request,s))return null;
  const r=raw.request;
  if(!uint(r.version)||r.version<1||r.version>1000||typeof r.state!=='string'||!Object.hasOwn(purchaseLabels,r.state)||
    !uint(r.totalKopecks)||!Array.isArray(r.lines)||r.lines.length<1||r.lines.length>100||
    r.supplierOrderCreated!==false||r.paymentCreated!==false||r.stockMovementCreated!==false)return null;
  let total=0;const ids=new Set<string>(),skus=new Set<string>();
  const lines:{lineId:string;skuId:string;quantity:number;unitPriceKopecks:number;receivedQuantity:number;remainingQuantity:number}[]=[];
  for(const l of r.lines){
    if(!rec(l)||!uuid(l.lineId)||!uuid(l.skuId)||ids.has(l.lineId)||skus.has(l.skuId)||!uint(l.quantity)||l.quantity<1||
      !uint(l.unitPriceKopecks)||l.unitPriceKopecks<1||!uint(l.receivedQuantity)||!uint(l.remainingQuantity)||
      l.receivedQuantity>l.quantity||l.remainingQuantity!==l.quantity-l.receivedQuantity)return null;
    ids.add(l.lineId);skus.add(l.skuId);total+=l.quantity*l.unitPriceKopecks;
    if(!uint(total))return null;
    lines.push({lineId:l.lineId,skuId:l.skuId,quantity:l.quantity,unitPriceKopecks:l.unitPriceKopecks,receivedQuantity:l.receivedQuantity,remainingQuantity:l.remainingQuantity});
  }
  const approved=['approved','partially_received','received','closed_short'].includes(r.state);
  if(total!==r.totalKopecks||(approved?(!uint(r.approvedLimitKopecks)||r.approvedTotalKopecks!==total||total>r.approvedLimitKopecks):
    (r.approvedLimitKopecks!==null||r.approvedTotalKopecks!==null)))return null;
  if(r.state==='received'&&lines.some(l=>l.remainingQuantity!==0))return null;
  if((!approved||r.state==='approved')&&lines.some(l=>l.receivedQuantity!==0))return null;
  if(r.state==='partially_received'&&(!lines.some(l=>l.receivedQuantity>0)||!lines.some(l=>l.remainingQuantity>0)))return null;
  if(r.state==='closed_short'&&(typeof r.shortageReason!=='string'||!r.shortageReason.trim()||!lines.some(l=>l.remainingQuantity>0)))return null;
  if(r.state!=='closed_short'&&r.shortageReason!==null)return null;
  return {version:r.version,state:r.state as keyof typeof purchaseLabels,totalKopecks:total,lines,
    approvedLimitKopecks:r.approvedLimitKopecks as number|null,shortageReason:r.shortageReason as string|null};
}
export const formatKopecks=(n:number)=>{const a=BigInt(n);return (a/100n).toLocaleString('ru-RU')+','+String(a%100n).padStart(2,'0')+' ₽';};
