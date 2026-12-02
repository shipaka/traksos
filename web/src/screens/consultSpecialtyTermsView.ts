import {visibleQuote,sameQuoteContext,type QuoteContext,type QuoteLease} from './consultSpecialtyQuoteView.ts';
import type {ReceiptGrant} from './consultSpecialtyConsentView.ts';

export const CONSULT_TERMS_PATH='/api/consult/specialty/terms';
export type TermsDraft=Readonly<{description:string;problem:string|null;paymentMethod:'online'|'invoice'}>;
export type TermsView=Readonly<{termsRevision:string;quoteId:string;vehicleId:string|null;specialty:string;tariffRevision:string;total:number;
  issuedAt:number;expiresAt:number;description:string;problem:string|null;paymentMethod:'online'|'invoice';
  vehicle:Readonly<{id:string;brand:string;model:string|null;year:number|null}>|null;clientOfferId:string;privacyOfferId:string}>;
const record=(x:unknown):x is Record<string,unknown>=>x!==null&&typeof x==='object'&&!Array.isArray(x);
const exact=(x:Record<string,unknown>,keys:string[])=>Object.keys(x).length===keys.length&&keys.every(k=>Object.hasOwn(x,k));
const uuid=(x:unknown):x is string=>typeof x==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(x);
const text=(x:unknown,n:number):x is string=>typeof x==='string'&&!!x.trim()&&x.length<=n&&!/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(x);
const draftOK=(d:TermsDraft)=>!!d&&text(d.description,1000)&&(d.problem===null||text(d.problem,40))&&(d.paymentMethod==='online'||d.paymentMethod==='invoice');
function vehicleFor(v:unknown,id:string|null):TermsView['vehicle']|undefined{
  if(id===null)return v===null?null:undefined;
  if(!record(v)||!exact(v,['id','brand','model','year'])||v.id!==id||!text(v.brand,40)||
     !(v.model===null||text(v.model,40))||!(v.year===null||(typeof v.year==='number'&&Number.isInteger(v.year)&&v.year>=1950&&v.year<=2100)))return undefined;
  return Object.freeze({id,brand:v.brand,model:v.model,year:v.year});
}
function liveContext(lease:QuoteLease,current:QuoteContext|null,g:ReceiptGrant|null,wall:number,mono:number,skewMs:number){
  return !!g&&uuid(g.scope.actorId)&&uuid(g.scope.clientId)&&sameQuoteContext(current,lease.context)&&
    g.scope.actorId===lease.context.actorId&&g.sessionMarker===lease.context.sessionMarker&&g.generation===lease.context.generation&&
    (g.scope.actorId===g.scope.clientId||lease.quote.vehicleId!==null)&&visibleQuote(lease,current,wall,mono,skewMs);
}
/** Review data only. This never grants the ReviewedTerms.approved purchase
 * capability: payment/order writer, offer display and root integration are
 * separate release gates. No storage or network side effects here. */
export function buildConsultTermsRequest(lease:QuoteLease,current:QuoteContext|null,g:ReceiptGrant|null,d:TermsDraft,wall:number,mono:number,skewMs:number){
  if(!liveContext(lease,current,g,wall,mono,skewMs)||!draftOK(d))return null;
  return Object.freeze({vehicleId:lease.quote.vehicleId,quoteId:lease.quote.quoteId,
    draft:Object.freeze({description:d.description,problem:d.problem,paymentMethod:d.paymentMethod})});
}
export function decodeConsultTermsView(raw:unknown,lease:QuoteLease,current:QuoteContext|null,g:ReceiptGrant|null,d:TermsDraft,wall:number,mono:number,skewMs:number):TermsView|null{
  const req=buildConsultTermsRequest(lease,current,g,d,wall,mono,skewMs),q=lease.quote;
  if(!req||!record(raw)||!exact(raw,['kind','termsRevision','quoteId','vehicleId','specialty','tariffRevision','total','issuedAt','expiresAt',
    'description','problem','paymentMethod','vehicle','clientOfferId','privacyOfferId'])||raw.kind!=='terms'||
    typeof raw.termsRevision!=='string'||!/^consult-terms:[a-f0-9]{64}$/.test(raw.termsRevision)||
    raw.quoteId!==q.quoteId||raw.vehicleId!==q.vehicleId||raw.specialty!==q.specialty||raw.tariffRevision!==q.tariffRevision||
    raw.total!==q.total||raw.issuedAt!==q.issuedAt||raw.expiresAt!==q.expiresAt||
    raw.description!==d.description||raw.problem!==d.problem||raw.paymentMethod!==d.paymentMethod||
    !uuid(raw.clientOfferId)||!uuid(raw.privacyOfferId)||raw.clientOfferId===raw.privacyOfferId)return null;
  const vehicle=vehicleFor(raw.vehicle,q.vehicleId);if(vehicle===undefined)return null;
  return Object.freeze({termsRevision:raw.termsRevision,quoteId:q.quoteId,vehicleId:q.vehicleId,specialty:q.specialty,tariffRevision:q.tariffRevision,
    total:q.total,issuedAt:q.issuedAt,expiresAt:q.expiresAt,description:d.description,problem:d.problem,paymentMethod:d.paymentMethod,
    vehicle,clientOfferId:raw.clientOfferId,privacyOfferId:raw.privacyOfferId});
}
