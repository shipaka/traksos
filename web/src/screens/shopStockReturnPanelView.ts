import {buildReceivingCommand,type EvidenceChoice} from './shopReceivingEditorView.ts';
import type {ReceivingView} from './shopReceivingView.ts';
import {readStockReturnPair,type StockReturnPair,type ReturnGrant,type ReturnClientView} from './shopStockReturnClient.ts';
type Obj=Record<string,unknown>;
const obj=(x:unknown):x is Obj=>!!x&&typeof x==='object'&&!Array.isArray(x);
const exact=(x:Obj,k:string[])=>Object.keys(x).length===k.length&&k.every(a=>Object.prototype.hasOwnProperty.call(x,a));
const uuid=(x:unknown):x is string=>typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(x);
const label=(x:unknown):x is string=>typeof x==='string'&&x.length>0&&x.length<=120&&x===x.trim()&&!/[\p{C}]/u.test(x);
const integer=(x:unknown,min:number,max:number):x is number=>typeof x==='number'&&Number.isSafeInteger(x)&&x>=min&&x<=max;
export type StockChoice={receiptLineId:string;stockReceiptEventId:string;stockVersion:number;maximum:number;warehouseLabel:string;brand:string;article:string};
export type ReturnOptions={choices:StockChoice[];evidence:EvidenceChoice[]};
export type ReturnDraft={receiptLineId:string;quantity:string;observedAt:string;reason:string;references:string[]};
export const blankReturnDraft=():ReturnDraft=>({receiptLineId:'',quantity:'1',observedAt:'',reason:'',references:[]});
function matches(grant:ReturnGrant,v:ReceivingView){
  return grant.orderId===v.orderId&&grant.legalScope===v.legalScope&&grant.authorityRevision===v.authorityRevision;
}
// The caller must independently obtain these options from the canonical
// physical allocation authority. Receiving history alone is not stock proof.
export function readStockReturnOptions(raw:unknown,g:ReturnGrant,v:ReceivingView):ReturnOptions|null{
  const keys=['actorId','sessionEpoch','generation','organizationId','skuId','orderId','legalScope','authorityRevision','receivingVersion','choices','evidence'];
  if(!matches(g,v)||!g.canAppend||!g.canReceipt||!obj(raw)||!exact(raw,keys)||
    keys.slice(0,8).some(k=>raw[k]!==g[k as keyof ReturnGrant])||
    raw.receivingVersion!==v.version||!Array.isArray(raw.choices)||raw.choices.length>200||
    !Array.isArray(raw.evidence)||raw.evidence.length>100)return null;
  const choices:StockChoice[]=[],evidence:EvidenceChoice[]=[];
  for(const c of raw.choices){
    if(!obj(c)||!exact(c,['receiptLineId','stockReceiptEventId','stockVersion','maximum','warehouseLabel','brand','article'])||
      !uuid(c.receiptLineId)||!uuid(c.stockReceiptEventId)||!integer(c.stockVersion,1,9999)||
      !integer(c.maximum,1,9999)||!label(c.warehouseLabel)||!label(c.brand)||!label(c.article)||
      choices.some(x=>x.receiptLineId===c.receiptLineId||x.stockReceiptEventId===c.stockReceiptEventId))return null;
    const r=v.returnChoices.find(x=>x.lineId===c.receiptLineId);
    if(!r||!r.productId||r.brand!==c.brand||r.article!==c.article||r.remaining<c.maximum)return null;
    choices.push({receiptLineId:c.receiptLineId,stockReceiptEventId:c.stockReceiptEventId,stockVersion:c.stockVersion,
      maximum:c.maximum,warehouseLabel:c.warehouseLabel,brand:c.brand,article:c.article});
  }
  for(const e of raw.evidence){
    if(!obj(e)||!exact(e,['referenceId','kind','label'])||!uuid(e.referenceId)||
      !(e.kind==='photo'||e.kind==='document')||!label(e.label)||evidence.some(x=>x.referenceId===e.referenceId))return null;
    evidence.push({referenceId:e.referenceId,kind:e.kind,label:e.label});
  }
  return {choices,evidence};
}
export function buildStockReturnReview(g:ReturnGrant,v:ReceivingView,options:ReturnOptions,d:ReturnDraft,
  ids:{receivingEventId:string;stockEventId:string;returnRef:string}):StockReturnPair|null{
  const c=options.choices.find(x=>x.receiptLineId===d.receiptLineId);
  if(!matches(g,v)||!g.canAppend||!g.canReceipt||!c||!/^\d{1,4}$/.test(d.quantity)||
    Number(d.quantity)>c.maximum||!d.reason.trim()||d.reason.trim().length>2000||
    new Set(Object.values(ids)).size!==3||Object.values(ids).some(x=>!uuid(x)))return null;
  const receiving=buildReceivingCommand(v,{kind:'return',lines:[],receiptLineId:d.receiptLineId,quantity:d.quantity,
    observedAt:d.observedAt,references:d.references,confirmed:true},options.evidence,ids.receivingEventId);
  if(!receiving)return null;
  return readStockReturnPair({scope:{organizationId:g.organizationId,skuId:g.skuId},
    stock:{eventId:ids.stockEventId,expectedVersion:c.stockVersion,action:{kind:'supplier_returned',
      stockReceiptEventId:c.stockReceiptEventId,returnRef:ids.returnRef,quantity:Number(d.quantity),reason:d.reason.trim()}},receiving});
}
export function returnPanelActions(state:ReturnClientView,g:ReturnGrant,options:ReturnOptions|null){
  return {refresh:g.canReceipt&&state.state!=='busy',receipt:g.canReceipt&&state.state==='unresolved',
    review:g.canAppend&&g.canReceipt&&state.state==='idle'&&!!options?.choices.length&&!!options.evidence.length};
}
// Parent provides an epoch that changes synchronously on any relevant grant,
// lifecycle, receiving version, options or controller state transition.
// A render token is never a server authorization.
export function allowReturnPanelAction(renderEpoch:string,currentEpoch:string,live:boolean){
  return live&&renderEpoch.length>0&&renderEpoch===currentEpoch;
}
