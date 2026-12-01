import {createHash} from 'node:crypto';
import type {OrderStatus} from './orderState.ts';

// P12-01: an advisory consent fence, not an order write or pricing engine.
export interface RoadLocation {lat:number;lng:number;regionId:string;zoneId:string}
export interface LocationOrderSnapshot {
  orderId:string;revision:string;ownerId:string;performerId:string|null;
  status:OrderStatus;service:string;location:RoadLocation;
  agreedCallOut:number; // minor units, excludes separately handled fees
  // Explicit canonical verification; unsupported linked orders or financial states fail closed.
  standaloneRoadCall:boolean;reconsentEligible:boolean;
}
export interface LocationTariffEvidence {
  orderId:string;orderRevision:string;quoteId:string;tariffRevision:string;
  location:RoadLocation;callOut:number;currency:'RUB';
  issuedAtMs:number;expiresAtMs:number;
  // Only from existing server regional validation and tariff calculation, never client input.
  verified:boolean;
}
export interface LocationChangeProposal {
  proposalId:string;orderId:string;orderRevision:string;ownerId:string;performerId:string;
  status:'accepted'|'en_route';service:string;previousLocation:RoadLocation;nextLocation:RoadLocation;
  oldCallOut:number;newCallOut:number;currency:'RUB';quoteId:string;tariffRevision:string;
  issuedAtMs:number;expiresAtMs:number;digest:string;
}
export interface LocationConsent {
  actorId:string;role:'owner'|'performer';decision:'approve'|'reject';
  proposalDigest:string;decidedAtMs:number;
}
export type LocationReadiness='blocked'|'pending'|'rejected'|'ready_for_transaction_review';
const id=(v:unknown):v is string=>typeof v==='string'&&/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,159}$/.test(v);
const time=(v:unknown):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=0&&v<=8_640_000_000_000_000;
const money=(v:unknown):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=0;
const point=(p:RoadLocation):boolean=>!!p&&typeof p.lat==='number'&&Number.isFinite(p.lat)&&Math.abs(p.lat)<=90&&
  typeof p.lng==='number'&&Number.isFinite(p.lng)&&Math.abs(p.lng)<=180&&!(p.lat===0&&p.lng===0)&&id(p.regionId)&&id(p.zoneId);
const samePoint=(a:RoadLocation,b:RoadLocation)=>a.lat===b.lat&&a.lng===b.lng&&a.regionId===b.regionId&&a.zoneId===b.zoneId;
const tuple=(p:RoadLocation)=>[p.lat,p.lng,p.regionId,p.zoneId];
function proposalDigest(p:Omit<LocationChangeProposal,'digest'>):string{
  return createHash('sha256').update(JSON.stringify(['traksos-location-v1',p.proposalId,p.orderId,p.orderRevision,
    p.ownerId,p.performerId,p.status,p.service,tuple(p.previousLocation),tuple(p.nextLocation),p.oldCallOut,
    p.newCallOut,p.currency,p.quoteId,p.tariffRevision,p.issuedAtMs,p.expiresAtMs])).digest('hex');
}
function eligible(o:LocationOrderSnapshot):o is LocationOrderSnapshot&{performerId:string;status:'accepted'|'en_route'}{
  return !!o&&id(o.orderId)&&id(o.revision)&&id(o.ownerId)&&id(o.performerId)&&o.ownerId!==o.performerId&&
    (o.status==='accepted'||o.status==='en_route')&&id(o.service)&&o.service!=='consult'&&
    o.standaloneRoadCall===true&&o.reconsentEligible===true&&point(o.location)&&money(o.agreedCallOut);
}
function validQuote(o:LocationOrderSnapshot,q:LocationTariffEvidence,now:number):boolean{
  return !!q&&q.verified===true&&q.orderId===o.orderId&&q.orderRevision===o.revision&&id(q.quoteId)&&id(q.tariffRevision)&&
    q.currency==='RUB'&&point(q.location)&&q.location.regionId===o.location.regionId&&
    (q.location.lat!==o.location.lat||q.location.lng!==o.location.lng)&&money(q.callOut)&&
    time(q.issuedAtMs)&&time(q.expiresAtMs)&&q.issuedAtMs<=now&&now<q.expiresAtMs;
}
export function proposeLocationChange(o:LocationOrderSnapshot,q:LocationTariffEvidence,proposalId:string,now:number):LocationChangeProposal|null{
  if(!time(now)||!id(proposalId)||!eligible(o)||!validQuote(o,q,now))return null;
  const p:Omit<LocationChangeProposal,'digest'>={proposalId,orderId:o.orderId,orderRevision:o.revision,
    ownerId:o.ownerId,performerId:o.performerId,status:o.status,service:o.service,
    previousLocation:{...o.location},nextLocation:{...q.location},oldCallOut:o.agreedCallOut,newCallOut:q.callOut,
    currency:'RUB',quoteId:q.quoteId,tariffRevision:q.tariffRevision,issuedAtMs:now,expiresAtMs:q.expiresAtMs};
  return {...p,digest:proposalDigest(p)};
}
// Re-read canonical order and quote before using this result under the same transaction.
// A positive result is NOT permission to change price, location, reserve money or dispatch.
export function locationChangeReadiness(p:LocationChangeProposal,o:LocationOrderSnapshot,q:LocationTariffEvidence,
  consents:readonly LocationConsent[],now:number):LocationReadiness{
  if(!p||!time(now)||!time(p.issuedAtMs)||p.issuedAtMs>now||!eligible(o)||!validQuote(o,q,now)||
    !point(p.previousLocation)||!point(p.nextLocation)||!id(p.proposalId)||
    p.digest!==proposalDigest(p)||p.orderId!==o.orderId||p.orderRevision!==o.revision||p.ownerId!==o.ownerId||
    p.performerId!==o.performerId||p.status!==o.status||p.service!==o.service||
    !samePoint(p.previousLocation,o.location)||p.oldCallOut!==o.agreedCallOut||
    p.quoteId!==q.quoteId||p.tariffRevision!==q.tariffRevision||p.newCallOut!==q.callOut||p.currency!==q.currency||
    p.expiresAtMs!==q.expiresAtMs||p.issuedAtMs<q.issuedAtMs||now>=p.expiresAtMs||
    !samePoint(p.nextLocation,q.location)||!Array.isArray(consents)||consents.length>2)return 'blocked';
  const seen=new Set<string>();
  let rejected=false;
  for(const c of consents){
    if(!c||(c.role!=='owner'&&c.role!=='performer')||
      c.actorId!==(c.role==='owner'?p.ownerId:p.performerId)||seen.has(c.role)||
      c.proposalDigest!==p.digest||(c.decision!=='approve'&&c.decision!=='reject')||
      !time(c.decidedAtMs)||c.decidedAtMs<p.issuedAtMs||c.decidedAtMs>now||c.decidedAtMs>=p.expiresAtMs)return 'blocked';
    seen.add(c.role);
    if(c.decision==='reject')rejected=true;
  }
  if(rejected)return 'rejected';
  return seen.size===2?'ready_for_transaction_review':'pending';
}
