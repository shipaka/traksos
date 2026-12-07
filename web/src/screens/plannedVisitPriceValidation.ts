import type {Negotiation} from './plannedVisitNegotiationValidation.ts';
import type {Shared} from './plannedVisitScopeValidation.ts';
export type Buffers={prepMinutes:number;travelMinutes:number;afterMinutes:number};
type Limits={usual:number;floor:number;ceil:number};
type Base={reservationId:string;version:number};
type Empty=Base&{kind:'planned_price_empty';scopeId:string;limits:Limits;hour:number|null;minPrep:number};
type Proposal={scopeId:string;quoteId:string;service:string;currency:'RUB';unit:'kopecks';workIncluded:false;partsIncluded:false;
  limits:Limits;minPrep:number;feePct:number;interval:Buffers&{startsAt:string;endsAt:string};
  amount:{callOut:number;hour:number|null;clientFee:number;callOutWithFee:number}};
export type Price=Base&{kind:'planned_price';priceId:string;proposal:Proposal;reviewed:boolean;
  capacity:{overlap:boolean;activeJob:boolean;availabilityVerified:false;slotReserved:false};
  financialConsent:false;bookingConfirmed:false;orderCreated:false};
const obj=(x:unknown):x is Record<string,unknown>=>!!x&&typeof x==='object'&&!Array.isArray(x);
const int=(x:unknown):x is number=>typeof x==='number'&&Number.isSafeInteger(x)&&x>=0;
const uuid=(x:unknown):x is string=>typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(x);
const limits=(x:unknown):x is Limits=>obj(x)&&int(x.usual)&&int(x.floor)&&int(x.ceil)&&x.floor<=x.ceil;
const fail=():never=>{throw Error('Не удалось проверить предложение цены и времени');};
export function checkPrice(value:unknown,row:Negotiation,scope:Shared):Empty|Price{
  if(!obj(value)||value.reservationId!==row.id||value.version!==row.version||scope.decision!=='accepted')return fail();
  if(value.kind==='planned_price_empty'){
    if(value.scopeId!==scope.scopeId||!limits(value.limits)||value.limits.usual!==scope.snapshot.tariff.callOut||
      (value.hour!==null&&!int(value.hour))||!int(value.minPrep))return fail();
    return {kind:'planned_price_empty',reservationId:row.id,version:row.version,scopeId:scope.scopeId,limits:value.limits,hour:value.hour,minPrep:value.minPrep};
  }
  if(value.kind!=='planned_price'||!uuid(value.priceId)||typeof value.reviewed!=='boolean'||value.financialConsent!==false||
    value.bookingConfirmed!==false||value.orderCreated!==false||!obj(value.capacity)||typeof value.capacity.overlap!=='boolean'||
    typeof value.capacity.activeJob!=='boolean'||value.capacity.availabilityVerified!==false||value.capacity.slotReserved!==false||!obj(value.proposal))return fail();
  const p=value.proposal;
  if(p.scopeId!==scope.scopeId||p.quoteId!==scope.quoteId||p.service!==row.service||p.currency!=='RUB'||p.unit!=='kopecks'||
    p.workIncluded!==false||p.partsIncluded!==false||p.feePct!==scope.snapshot.feePct||!int(p.minPrep)||!limits(p.limits)||p.limits.usual!==scope.snapshot.tariff.callOut||!obj(p.interval)||!obj(p.amount))return fail();
  const i=p.interval,a=p.amount;
  if(!int(i.prepMinutes)||i.prepMinutes<p.minPrep||i.prepMinutes>1440||!int(i.travelMinutes)||i.travelMinutes<1||i.travelMinutes>1440||
    !int(i.afterMinutes)||i.afterMinutes<1||i.afterMinutes>1440||typeof i.startsAt!=='string'||typeof i.endsAt!=='string'||
    Date.parse(i.startsAt)!==Date.parse(row.startsAt)-(i.prepMinutes+i.travelMinutes)*60000||
    Date.parse(i.endsAt)!==Date.parse(row.endsAt)+i.afterMinutes*60000||Date.parse(i.endsAt)-Date.parse(i.startsAt)>48*3600000||
    !int(a.callOut)||a.callOut<p.limits.floor||a.callOut>p.limits.ceil||(a.hour!==null&&!int(a.hour))||
    !int(a.clientFee)||a.clientFee!==Math.min(500000,Math.max(0,Math.round(a.callOut*scope.snapshot.feePct/100)))||
    !int(a.callOutWithFee)||a.callOutWithFee!==a.callOut+a.clientFee)return fail();
  return {kind:'planned_price',reservationId:row.id,version:row.version,priceId:value.priceId,reviewed:value.reviewed,
    proposal:{scopeId:scope.scopeId,quoteId:scope.quoteId,service:row.service,currency:'RUB',unit:'kopecks',workIncluded:false,partsIncluded:false,
      limits:{usual:p.limits.usual,floor:p.limits.floor,ceil:p.limits.ceil},minPrep:p.minPrep,feePct:scope.snapshot.feePct,
      interval:{startsAt:new Date(i.startsAt).toISOString(),endsAt:new Date(i.endsAt).toISOString(),prepMinutes:i.prepMinutes,travelMinutes:i.travelMinutes,afterMinutes:i.afterMinutes},
      amount:{callOut:a.callOut,hour:a.hour,clientFee:a.clientFee,callOutWithFee:a.callOutWithFee}},
    capacity:{overlap:value.capacity.overlap,activeJob:value.capacity.activeJob,availabilityVerified:false,slotReserved:false},
    financialConsent:false,bookingConfirmed:false,orderCreated:false};
}
export function checkPriceReview(value:unknown,row:Negotiation,scope:Shared,prior:Price){
  const next=checkPrice(value,row,scope);
  if(next.kind!=='planned_price'||next.priceId!==prior.priceId||!next.reviewed||JSON.stringify(next.proposal)!==JSON.stringify(prior.proposal))return fail();
  return next;
}
export function checkPriceProposal(value:unknown,row:Negotiation,scope:Shared,callOut:number,buffers:Buffers){
  const next=checkPrice(value,row,scope);
  if(next.kind!=='planned_price'||next.proposal.amount.callOut!==callOut||next.proposal.interval.prepMinutes!==buffers.prepMinutes||
    next.proposal.interval.travelMinutes!==buffers.travelMinutes||next.proposal.interval.afterMinutes!==buffers.afterMinutes)return fail();
  return next;
}
