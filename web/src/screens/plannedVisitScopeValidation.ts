import {checkQuote,zones,type Quote,type Site} from './plannedVisitEstimateValidation.ts';
import type {Negotiation} from './plannedVisitNegotiationValidation.ts';
type Empty={kind:'planned_scope_empty';reservationId:string;version:number};
export type Shared={kind:'planned_scope';reservationId:string;version:number;scopeId:string;quoteId:string;description:string;
  decision:'pending'|'accepted'|'declined';snapshot:Quote['snapshot'];capacity:{overlap:boolean;activeJob:boolean;availabilityVerified:false;slotReserved:false};
  financialConsent:false;bookingConfirmed:false;orderCreated:false};
const obj=(x:unknown):x is Record<string,unknown>=>!!x&&typeof x==='object'&&!Array.isArray(x);
const uuid=(x:unknown):x is string=>typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(x);
const fail=():never=>{throw Error('Не удалось проверить согласование условий.');};
export function checkScope(value:unknown,row:Negotiation):Empty|Shared{
  if(!obj(value)||value.reservationId!==row.id||value.version!==row.version||row.status!=='selected')return fail();
  if(value.kind==='planned_scope_empty')return {kind:'planned_scope_empty',reservationId:row.id,version:row.version};
  if(value.kind!=='planned_scope'||!uuid(value.scopeId)||!uuid(value.quoteId)||typeof value.description!=='string'||
    value.description.trim().length<5||value.description.length>1000||typeof value.decision!=='string'||!['pending','accepted','declined'].includes(value.decision)||
    value.financialConsent!==false||value.bookingConfirmed!==false||value.orderCreated!==false||!obj(value.capacity)||
    typeof value.capacity.overlap!=='boolean'||typeof value.capacity.activeJob!=='boolean'||value.capacity.availabilityVerified!==false||value.capacity.slotReserved!==false||
    !obj(value.snapshot)||!obj(value.snapshot.site))return fail();
  const raw=value.snapshot.site;
  if((raw.regionId!=='spb'&&raw.regionId!=='lo')||typeof raw.zoneId!=='string'||!zones[raw.regionId].some(z=>z[0]===raw.zoneId)||
    typeof raw.address!=='string'||raw.address.trim().length<3||raw.address.length>500||
    (raw.tier!=='eco'&&raw.tier!=='comfort'&&raw.tier!=='pro'))return fail();
  const site:Site={regionId:raw.regionId,zoneId:raw.zoneId,address:raw.address,tier:raw.tier};
  const quote=checkQuote({kind:'planned_estimate',reservationId:row.id,version:row.version,quoteId:value.quoteId,snapshot:value.snapshot,
    financialConsent:false,bookingConfirmed:false,orderCreated:false},row,site);
  return {kind:'planned_scope',reservationId:row.id,version:row.version,scopeId:value.scopeId,quoteId:value.quoteId,
    description:value.description,decision:value.decision as Shared['decision'],snapshot:quote.snapshot,
    capacity:{overlap:value.capacity.overlap,activeJob:value.capacity.activeJob,availabilityVerified:false,slotReserved:false},
    financialConsent:false,bookingConfirmed:false,orderCreated:false};
}
export function checkShared(value:unknown,row:Negotiation,quote:Quote,description:string){
  const next=checkScope(value,row);
  if(next.kind!=='planned_scope'||next.quoteId!==quote.quoteId||next.description!==description.trim()||
    JSON.stringify(next.snapshot)!==JSON.stringify(quote.snapshot))return fail();
  return next;
}
export function checkScopeDecision(value:unknown,row:Negotiation,prior:Shared,accept:boolean){
  const next=checkScope(value,row);
  if(next.kind!=='planned_scope'||next.scopeId!==prior.scopeId||next.quoteId!==prior.quoteId||next.description!==prior.description||
    JSON.stringify(next.snapshot)!==JSON.stringify(prior.snapshot)||next.decision!==(accept?'accepted':'declined'))return fail();
  return next;
}
