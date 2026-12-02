import type {Queryable} from '../db/index.ts';
import {locationChangeReadiness,proposeLocationChange,type LocationOrderSnapshot,type LocationTariffEvidence,
  type RoadLocation} from '../domain/orderLocationConsent.ts';
import {assertRegionalTariff,CoverageError} from '../domain/regionalCoverage.ts';
import {readLockedLocationBaseline} from './orderLocationLockedEvidence.ts';
import {readLocationRevisionFence} from './orderLocationRevisionFence.ts';
import type {LocationIssuePolicy,LocationIssueScope} from './orderLocationProposalStore.ts';
import type {LocationDecisionPolicy} from './orderLocationDecisionStore.ts';

export type LocationQuoteLookup=
  | {kind:'issue';requestId:string}
  | {kind:'decision';proposalId:string;quoteId:string;tariffRevision:string};
/** Existing server tariff workflow only. Must use q, lock authoritative tariff
 * inputs, and return the immutable original quote on request-key/quote-ID
 * replay. Reject obsolete tariffs, unsupported routes and eligibility gaps.
 * Never mint a fresh quote on a replay, trust browser price, or call a bank. */
export type LockedLocationQuoteReader=(q:Queryable,order:Readonly<LocationOrderSnapshot>,
  location:Readonly<RoadLocation>,lookup:Readonly<LocationQuoteLookup>)=>Promise<LocationTariffEvidence|null>;
const same=(a:RoadLocation,b:RoadLocation)=>!!a&&!!b&&a.lat===b.lat&&a.lng===b.lng&&a.regionId===b.regionId&&a.zoneId===b.zoneId;
const key=(v:unknown):v is string=>typeof v==='string'&&/^[A-Za-z0-9][A-Za-z0-9_.:-]{7,99}$/.test(v);
async function clock(q:Queryable):Promise<number|null>{
  const v=(await q.one<{ms:string}>('select floor(extract(epoch from clock_timestamp())*1000)::text as ms'))?.ms;
  if(typeof v!=='string'||!/^\d{1,16}$/.test(v))return null;
  const n=Number(v);return Number.isSafeInteger(n)&&n>=0&&n<=8_640_000_000_000_000?n:null;
}
/** Policy composition for advisory issue/decision only. Uses real T6 and T7
 * readers; partial financial baseline never becomes an apply authorization. */
export function createLocationPolicies(readQuote:LockedLocationQuoteReader):{issue:LocationIssuePolicy;decision:LocationDecisionPolicy}{
  async function evidence(q:Queryable,s:Readonly<LocationIssueScope>,l:Readonly<RoadLocation>,
    lookup:Readonly<LocationQuoteLookup>,ownerOnly:boolean){
    const first=await readLockedLocationBaseline(q,s);
    if(!first||first.authority.actorId!==s.actorId||first.authority.orderId!==s.orderId||
      (ownerOnly&&first.authority.role!=='owner'))return null;
    const a=first.authority;
    const scope={orderId:a.orderId,ownerId:a.ownerId,performerId:a.performerId};
    const fence=await readLocationRevisionFence(q,scope);
    if(!fence||!l||l.regionId!==a.location.regionId||(l.regionId!=='spb'&&l.regionId!=='lo')||
      !Number.isFinite(l.lat)||!Number.isFinite(l.lng))return null;
    try{assertRegionalTariff({service:a.service,regionId:l.regionId,zoneId:l.zoneId,lat:l.lat,lng:l.lng},true);}
    catch(e){if(e instanceof CoverageError)return null;throw e;}
    const order:LocationOrderSnapshot={orderId:a.orderId,revision:fence.orderRevision,ownerId:a.ownerId,
      performerId:a.performerId,status:a.status,service:a.service,location:{...a.location},
      agreedCallOut:a.agreedCallOut,standaloneRoadCall:true,reconsentEligible:true};
    const quote=await readQuote(q,Object.freeze({...order,location:Object.freeze({...order.location})}),
      Object.freeze({...l}),Object.freeze({...lookup}));
    if(!quote||!same(quote.location,l))return null;
    const stableQuote=structuredClone(quote);
    if(lookup.kind==='decision'&&(stableQuote.quoteId!==lookup.quoteId||stableQuote.tariffRevision!==lookup.tariffRevision))return null;
    // Reread after the tariff adapter, including session and partial financial rows.
    const last=await readLockedLocationBaseline(q,s),lastFence=await readLocationRevisionFence(q,scope);
    if(!last||!lastFence||lastFence.orderRevision!==fence.orderRevision||lastFence.authorityEpoch!==fence.authorityEpoch||
      last.baselineDigest!==first.baselineDigest||last.authority.actorId!==a.actorId||last.authority.role!==a.role||
      last.authority.ownerId!==a.ownerId||last.authority.performerId!==a.performerId||last.authority.status!==a.status||
      last.authority.service!==a.service||last.authority.agreedCallOut!==a.agreedCallOut||
      !same(last.authority.location,a.location)||last.authority.sessionExpiresAtMs!==a.sessionExpiresAtMs)return null;
    const now=await clock(q);
    if(now===null||now>=a.sessionExpiresAtMs||!proposeLocationChange(order,stableQuote,'policy-check',now))return null;
    return {order,quote:stableQuote,epoch:fence.authorityEpoch,actorId:a.actorId,role:a.role,
      sessionExpiresAtMs:a.sessionExpiresAtMs,now};
  }
  return {
    async issue(q,s,l,requestId){
      if(!key(requestId))return null;
      const e=await evidence(q,s,l,{kind:'issue',requestId},true);
      return e?{order:e.order,quote:e.quote,epoch:e.epoch,actorId:e.actorId,
        ownerAuthorized:true,sessionExpiresAtMs:e.sessionExpiresAtMs}:null;
    },
    async decision(q,s,p){
      if(!p||p.orderId!==s.orderId||p.proposalId!==s.proposalId)return null;
      const e=await evidence(q,s,p.nextLocation,{kind:'decision',proposalId:p.proposalId,
        quoteId:p.quoteId,tariffRevision:p.tariffRevision},false);
      if(!e||locationChangeReadiness(p,e.order,e.quote,[],e.now)!=='pending')return null;
      return {order:e.order,quote:e.quote,epoch:e.epoch,sessionExpiresAtMs:e.sessionExpiresAtMs,
        authority:{verified:true,actorId:e.actorId,role:e.role,orderId:e.order.orderId,
          orderRevision:e.order.revision,proposalDigest:p.digest}};
    }
  };
}
