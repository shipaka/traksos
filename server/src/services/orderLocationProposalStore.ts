import {randomUUID} from 'node:crypto';
import type {Db,Queryable} from '../db/index.ts';
import {assertRegionalTariff,CoverageError} from '../domain/regionalCoverage.ts';
import {proposeLocationChange,locationChangeReadiness,type LocationChangeProposal,type LocationOrderSnapshot,
  type LocationTariffEvidence,type RoadLocation} from '../domain/orderLocationConsent.ts';

export interface LocationIssueScope {orderId:string;actorId:string;sessionHash:string}
export interface LocationIssueCommand {requestId:string;location:RoadLocation}
export interface LocationIssueEvidence {order:LocationOrderSnapshot;quote:LocationTariffEvidence;epoch:string;
  ownerAuthorized:boolean;actorId:string;sessionExpiresAtMs:number}
/** Must verify the exact live session, lock canonical authorization/epoch,
 * order and tariff inputs on q, and calculate the quote using existing rules.
 * No external effects; transaction retries are possible. */
export type LocationIssuePolicy=(q:Queryable,scope:Readonly<LocationIssueScope>,
  location:Readonly<RoadLocation>,requestId:string)=>Promise<LocationIssueEvidence|null>;
export type LocationIssueResult={kind:'blocked'}|{kind:'issued'|'duplicate';proposal:LocationChangeProposal};
type OrderRow={id:string;client_id:string;performer_id:string|null;service:string};
type ProposalRow={proposal_id:string;proposal_digest:string;order_revision:string;authority_epoch:string;
  proposal:LocationChangeProposal;issued_by:string;issue_request_id:string;expires_ms:string;
  retired_ms:string|null;applied_ms:string|null};
const blocked={kind:'blocked'} as const;
const uuid=(v:unknown):v is string=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const hash=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const key=(v:unknown):v is string=>typeof v==='string'&&/^[A-Za-z0-9][A-Za-z0-9_.:-]{7,99}$/.test(v);
const revision=(v:unknown):v is string=>typeof v==='string'&&/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,159}$/.test(v);
const time=(v:unknown):number|null=>{
  if(typeof v!=='string'||!/^\d{1,16}$/.test(v))return null;
  const n=Number(v);return Number.isSafeInteger(n)&&n>=0&&n<=8_640_000_000_000_000?n:null;
};
const point=(p:RoadLocation):boolean=>!!p&&Number.isFinite(p.lat)&&Number.isFinite(p.lng)&&
  Math.abs(p.lat)<=90&&Math.abs(p.lng)<=180&&!(p.lat===0&&p.lng===0)&&
  (p.regionId==='spb'||p.regionId==='lo')&&typeof p.zoneId==='string'&&/^[a-z0-9]{1,32}$/.test(p.zoneId);
const same=(a:RoadLocation,b:RoadLocation)=>!!a&&!!b&&a.lat===b.lat&&a.lng===b.lng&&a.regionId===b.regionId&&a.zoneId===b.zoneId;
const fields='proposal_id,proposal_digest,order_revision,authority_epoch,proposal,issued_by,issue_request_id,expires_ms::text,retired_ms::text,applied_ms::text';
async function clock(q:Queryable):Promise<number>{
  const n=time((await q.one<{ms:string}>('select floor(extract(epoch from clock_timestamp())*1000)::text as ms'))?.ms);
  if(n===null)throw new Error('location_issue_clock_invalid');
  return n;
}
export class OrderLocationProposalStore {
  constructor(private db:Db,private policy:LocationIssuePolicy,private enabled=false){}
  async issue(scope:LocationIssueScope,command:LocationIssueCommand):Promise<LocationIssueResult>{
    if(!this.enabled||this.db.driver!=='pg'||!scope||!uuid(scope.orderId)||!uuid(scope.actorId)||
      !hash(scope.sessionHash)||!command||!key(command.requestId)||!point(command.location))return blocked;
    const s=Object.freeze({...scope}),requestId=command.requestId;
    const l=Object.freeze({lat:command.location.lat,lng:command.location.lng,
      regionId:command.location.regionId,zoneId:command.location.zoneId});
    return this.db.tx<LocationIssueResult>(async q=>{
      const o=await q.one<OrderRow>('select id,client_id,performer_id,service from orders where id=$1 and client_id=$2 for update',[s.orderId,s.actorId]);
      if(!o||o.id!==s.orderId||o.client_id!==s.actorId||!uuid(o.performer_id)||o.performer_id===s.actorId||
        o.service==='consult')return blocked;
      try{assertRegionalTariff({service:o.service,regionId:l.regionId as 'spb'|'lo',zoneId:l.zoneId,lat:l.lat,lng:l.lng},true);}
      catch(e){if(e instanceof CoverageError)return blocked;throw e;}
      const live=await this.policy(q,s,l,requestId);
      if(!live||live.ownerAuthorized!==true||live.actorId!==s.actorId||!revision(live.epoch)||
        !live.order||!live.quote||live.order.orderId!==s.orderId||live.order.ownerId!==s.actorId||
        live.order.performerId!==o.performer_id||live.order.service!==o.service||!same(live.quote.location,l))return blocked;
      const now=await clock(q);
      if(!Number.isSafeInteger(live.sessionExpiresAtMs)||now>=live.sessionExpiresAtMs)return blocked;
      const old=await q.one<ProposalRow>(`select ${fields} from order_location_proposals where order_id=$1 and issued_by=$2 and issue_request_id=$3 for update`,[s.orderId,s.actorId,requestId]);
      if(old){
        const p=old.proposal;
        if(!p||old.retired_ms!==null||old.applied_ms!==null||old.issued_by!==s.actorId||
          old.issue_request_id!==requestId||old.proposal_id!==p.proposalId||old.proposal_digest!==p.digest||
          old.order_revision!==p.orderRevision||old.authority_epoch!==live.epoch||
          time(old.expires_ms)!==p.expiresAtMs||!same(p.nextLocation,l)||
          locationChangeReadiness(p,live.order,live.quote,[],now)!=='pending')return blocked;
        return {kind:'duplicate',proposal:p};
      }
      const current=await q.one<ProposalRow>(`select ${fields} from order_location_proposals where order_id=$1 and retired_ms is null and applied_ms is null for update`,[s.orderId]);
      const p=proposeLocationChange(live.order,live.quote,randomUUID(),now);
      // Provisional short quote lifetime; no implicit extension or new pricing formula.
      if(!p||p.expiresAtMs-now>300_000)return blocked;
      if(current){
        const expiry=time(current.expires_ms);
        if(expiry===null||!uuid(current.proposal_id)||expiry>now||current.retired_ms!==null||current.applied_ms!==null)return blocked;
        const retired=await q.one<{proposal_id:string}>(`update order_location_proposals set retired_ms=$3
          where order_id=$1 and proposal_id=$2 and retired_ms is null and applied_ms is null and expires_ms<=$3 returning proposal_id`,
          [s.orderId,current.proposal_id,now]);
        if(retired?.proposal_id!==current.proposal_id)throw new Error('location_issue_retire_conflict');
      }
      const inserted=await q.one<{proposal_id:string}>(`insert into order_location_proposals
        (order_id,proposal_id,proposal_digest,order_revision,authority_epoch,proposal,issued_by,issue_request_id,expires_ms)
        values($1,$2,$3,$4,$5,$6::jsonb,$7,$8,$9) returning proposal_id`,
        [s.orderId,p.proposalId,p.digest,p.orderRevision,live.epoch,JSON.stringify(p),s.actorId,requestId,p.expiresAtMs]);
      if(inserted?.proposal_id!==p.proposalId)throw new Error('location_issue_insert_failed');
      const after=await clock(q);
      if(after<now||after>=p.expiresAtMs||after>=live.sessionExpiresAtMs)throw new Error('location_issue_expired_during_write');
      return {kind:'issued',proposal:p};
    });
  }
}
