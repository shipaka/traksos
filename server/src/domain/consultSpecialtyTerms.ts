import {createHash} from 'node:crypto';
import type {ConsultQuote,ConsultScope,ConsultConsent} from './consultSpecialtyQuote.ts';
import type {ConsultOfferProof} from '../services/consultSpecialtyOfferAuthority.ts';

export type ConsultPaymentMethod='online'|'invoice';
export type ConsultTermsDraft=Readonly<{description:string;problem:string|null;paymentMethod:ConsultPaymentMethod}>;
export type ConsultVehicleSnapshot=Readonly<{id:string;brand:string;model:string|null;year:number|null}>;
export type ConsultTermsSnapshot=Readonly<{
  quoteId:string;scope:ConsultScope;specialty:string;tariffRevision:string;total:number;issuedAt:number;expiresAt:number;
  description:string;problem:string|null;paymentMethod:ConsultPaymentMethod;paymentRevision:string;
  vehicle:ConsultVehicleSnapshot|null;offers:ConsultOfferProof;
  service:'consult';tier:'eco';zoneId:'phone';clientFeePct:0;isSos:false;night:false;group:false;
}>;
export type ConsultTermsReview=Readonly<{revision:string;terms:ConsultTermsSnapshot}>;
const uuid=(x:unknown):x is string=>typeof x==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(x);
const record=(x:unknown):x is Record<string,unknown>=>x!==null&&typeof x==='object'&&!Array.isArray(x)&&
  (Object.getPrototypeOf(x)===Object.prototype||Object.getPrototypeOf(x)===null);
const exact=(x:Record<string,unknown>,keys:string[])=>Object.keys(x).length===keys.length&&keys.every(k=>Object.hasOwn(x,k));
const text=(x:unknown,max:number):x is string=>typeof x==='string'&&x.trim().length>0&&x.length<=max&&!/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(x);
const time=(x:unknown):x is number=>typeof x==='number'&&Number.isSafeInteger(x)&&x>=0;
const amount=(x:unknown):x is number=>typeof x==='number'&&Number.isSafeInteger(x)&&x>0&&x<=2147483647;
const scopeOK=(s:unknown):s is ConsultScope=>record(s)&&exact(s,['actorId','clientId','vehicleId'])&&uuid(s.actorId)&&uuid(s.clientId)&&
  (s.vehicleId===null||uuid(s.vehicleId))&&(s.actorId===s.clientId||s.vehicleId!==null);
export const sameConsultTermsScope=(a:ConsultScope,b:ConsultScope)=>a.actorId===b.actorId&&a.clientId===b.clientId&&a.vehicleId===b.vehicleId;
export function decodeConsultTermsDraft(raw:unknown):ConsultTermsDraft|null{
  if(!record(raw)||!exact(raw,['description','problem','paymentMethod'])||!text(raw.description,1000)||
    !(raw.problem===null||text(raw.problem,40))||!(raw.paymentMethod==='online'||raw.paymentMethod==='invoice'))return null;
  return Object.freeze({description:raw.description,problem:raw.problem,paymentMethod:raw.paymentMethod});
}
function vehicleOK(v:unknown,scope:ConsultScope):v is ConsultVehicleSnapshot|null{
  return scope.vehicleId===null?v===null:record(v)&&exact(v,['id','brand','model','year'])&&v.id===scope.vehicleId&&
    text(v.brand,40)&&(v.model===null||text(v.model,40))&&(v.year===null||(typeof v.year==='number'&&Number.isInteger(v.year)&&v.year>=1950&&v.year<=2100));
}
function offersOK(o:unknown):o is ConsultOfferProof{
  return record(o)&&exact(o,['revision','clientOfferId','privacyOfferId'])&&typeof o.revision==='string'&&/^consult-offers:[a-f0-9]{64}$/.test(o.revision)&&
    uuid(o.clientOfferId)&&uuid(o.privacyOfferId)&&o.clientOfferId!==o.privacyOfferId;
}
export function createConsultTermsReview(q:ConsultQuote,d:ConsultTermsDraft,v:ConsultVehicleSnapshot|null,o:ConsultOfferProof,paymentRevision:string):ConsultTermsReview|null{
  const draft=decodeConsultTermsDraft(d);
  if(!q||!draft||!uuid(q.id)||!scopeOK(q.scope)||typeof q.specialty!=='string'||!/^[a-z][a-z0-9_-]{0,63}$/.test(q.specialty)||
    !text(q.tariffRevision,128)||!amount(q.total)||!time(q.issuedAt)||!time(q.expiresAt)||q.expiresAt<=q.issuedAt||q.expiresAt-q.issuedAt>300000||
    !vehicleOK(v,q.scope)||!offersOK(o)||!text(paymentRevision,128))return null;
  const scope=Object.freeze({actorId:q.scope.actorId,clientId:q.scope.clientId,vehicleId:q.scope.vehicleId});
  const vehicle=v===null?null:Object.freeze({id:v.id,brand:v.brand,model:v.model,year:v.year});
  const offers=Object.freeze({revision:o.revision,clientOfferId:o.clientOfferId,privacyOfferId:o.privacyOfferId});
  const terms:ConsultTermsSnapshot=Object.freeze({quoteId:q.id,scope,specialty:q.specialty,tariffRevision:q.tariffRevision,total:q.total,
    issuedAt:q.issuedAt,expiresAt:q.expiresAt,...draft,paymentRevision,vehicle,offers,
    service:'consult',tier:'eco',zoneId:'phone',clientFeePct:0,isSos:false,night:false,group:false});
  // Fixed schema and explicit construction define the serialization, independent
  // of client key order or PostgreSQL JSONB object ordering.
  const revision='consult-terms:'+createHash('sha256').update('traksos:consult-terms:v1\n').update(JSON.stringify(terms)).digest('hex');
  return Object.freeze({revision,terms});
}
export function decodeConsultTermsSnapshot(raw:unknown):ConsultTermsReview|null{
  if(!record(raw)||!exact(raw,['quoteId','scope','specialty','tariffRevision','total','issuedAt','expiresAt','description','problem','paymentMethod',
    'paymentRevision','vehicle','offers','service','tier','zoneId','clientFeePct','isSos','night','group'])||
    raw.service!=='consult'||raw.tier!=='eco'||raw.zoneId!=='phone'||raw.clientFeePct!==0||raw.isSos!==false||raw.night!==false||raw.group!==false)return null;
  return createConsultTermsReview({id:raw.quoteId,scope:raw.scope,specialty:raw.specialty,tariffRevision:raw.tariffRevision,total:raw.total,
    issuedAt:raw.issuedAt,expiresAt:raw.expiresAt} as ConsultQuote,
    {description:raw.description,problem:raw.problem,paymentMethod:raw.paymentMethod} as ConsultTermsDraft,
    raw.vehicle as ConsultVehicleSnapshot|null,raw.offers as ConsultOfferProof,raw.paymentRevision as string);
}
export function matchesConsultTermsConsent(t:ConsultTermsSnapshot,s:ConsultScope,c:ConsultConsent):boolean{
  return sameConsultTermsScope(t.scope,s)&&c.accepted===true&&t.quoteId===c.quoteId&&t.specialty===c.specialty&&t.tariffRevision===c.tariffRevision&&t.total===c.total;
}
