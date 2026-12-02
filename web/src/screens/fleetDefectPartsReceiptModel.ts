import {samePartsGrant,type PartsGrant} from './fleetDefectPartsView.ts';

// Separate, server-derived permission for historical receipt disclosure.
// This is an interface contract, not an authorization implementation.
export type ReceiptGrant=Readonly<{scope:PartsGrant;canReadReceipts:true}>;
export type ReceiptFilter=Readonly<{requestId:string}|{beforeEventId:string|null}>;
export type HistoricalReceipt=Readonly<{sheetId:string;revision:number;requestId:string;eventId:string;recordedAt:string}>;
export type ReceiptPage=Readonly<{sheetId:string;revision:number;items:readonly HistoricalReceipt[];
  nextBeforeEventId:string|null;observation:'observed'|'not_observed'}>;
export type ReceiptEnvelope=Readonly<{grant:ReceiptGrant;receivedAt:number;page:ReceiptPage}>;

const uuid=(v:unknown):v is string=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const exact=(v:unknown,keys:string[]):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v)&&
  Object.keys(v).length===keys.length&&keys.every(k=>Object.prototype.hasOwnProperty.call(v,k));
export function sameReceiptGrant(a:unknown,b:unknown):boolean{
  return exact(a,['scope','canReadReceipts'])&&exact(b,['scope','canReadReceipts'])&&
    a.canReadReceipts===true&&b.canReadReceipts===true&&samePartsGrant(a.scope,b.scope);
}
export function normalizeReceiptFilter(raw:unknown):ReceiptFilter{
  if(exact(raw,['requestId'])&&uuid(raw.requestId))return Object.freeze({requestId:raw.requestId});
  if(exact(raw,['beforeEventId'])&&(raw.beforeEventId===null||uuid(raw.beforeEventId)))
    return Object.freeze({beforeEventId:raw.beforeEventId});
  throw Error('invalid_receipt_filter');
}
export function decodeReceiptPage(g:ReceiptGrant,filter:ReceiptFilter,raw:unknown):ReceiptPage{
  const f=normalizeReceiptFilter(filter);
  if(!sameReceiptGrant(g,g)||!exact(raw,['sheetId','revision','items','nextBeforeEventId','observation'])||
    raw.sheetId!==g.scope.sheetId||raw.revision!==g.scope.revision||
    !Array.isArray(raw.items)||raw.items.length>20||
    (raw.nextBeforeEventId!==null&&!uuid(raw.nextBeforeEventId))||
    raw.observation!==(raw.items.length?'observed':'not_observed'))throw Error('invalid_receipt_page');
  const items:HistoricalReceipt[]=[];const requests=new Set<string>(),events=new Set<string>();
  for(const x of raw.items){
    if(!exact(x,['sheetId','revision','eventId','requestId','recordedAt'])||
      x.sheetId!==g.scope.sheetId||x.revision!==g.scope.revision||!uuid(x.eventId)||!uuid(x.requestId)||
      typeof x.recordedAt!=='string'||!Number.isFinite(Date.parse(x.recordedAt))||
      new Date(x.recordedAt).toISOString()!==x.recordedAt||requests.has(x.requestId)||events.has(x.eventId))
      throw Error('invalid_receipt_page');
    requests.add(x.requestId);events.add(x.eventId);
    items.push(Object.freeze({sheetId:g.scope.sheetId,revision:g.scope.revision,
      eventId:x.eventId,requestId:x.requestId,recordedAt:x.recordedAt}));
  }
  if(raw.nextBeforeEventId!==null&&(items.length!==20||items[19].eventId!==raw.nextBeforeEventId))
    throw Error('invalid_receipt_page');
  if('requestId' in f&&(items.length>1||items.some(x=>x.requestId!==f.requestId)||raw.nextBeforeEventId!==null))
    throw Error('invalid_receipt_page');
  if('beforeEventId' in f&&f.beforeEventId!==null&&events.has(f.beforeEventId))throw Error('invalid_receipt_cursor');
  return Object.freeze({sheetId:g.scope.sheetId,revision:g.scope.revision,items:Object.freeze(items),
    nextBeforeEventId:raw.nextBeforeEventId,observation:raw.observation});
}
export function visibleReceiptPage(g:ReceiptGrant|null,e:ReceiptEnvelope|null,now:number){
  if(!g||!e||!sameReceiptGrant(g,e.grant)||!Number.isFinite(now)||!Number.isFinite(e.receivedAt)||
    e.receivedAt<0||now<e.receivedAt||now-e.receivedAt>=30000)return null;
  return e.page;
}
