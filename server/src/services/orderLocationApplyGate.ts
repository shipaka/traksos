import type {Db,Queryable} from '../db/index.ts';
import {locationChangeReadiness,type LocationChangeProposal,type LocationOrderSnapshot,
  type LocationTariffEvidence,type LocationConsent,type RoadLocation} from '../domain/orderLocationConsent.ts';
import type {LocationDecisionScope} from './orderLocationDecisionStore.ts';

export interface LocationApplyEvidence {
  actorId:string;ownerAuthorized:boolean;epoch:string;order:LocationOrderSnapshot;quote:LocationTariffEvidence;
  // Digest of complete locked canonical obligations, fees, payment/ledger state
  // and applicable terms. Equal call-out alone is NOT sufficient.
  financialDigest:string;noFinancialChangeVerified:boolean;
}
export interface LocationApplyPostEvidence {
  actorId:string;ownerAuthorized:boolean;epoch:string;order:LocationOrderSnapshot;
  financialDigest:string;noFinancialChangeVerified:boolean;
}
export interface LocationApplyAdapters {
  // All adapters must use q exclusively, lock shared authority and financial
  // records, and avoid external effects. Db.tx may retry the whole sequence.
  authorize(q:Queryable,s:Readonly<LocationDecisionScope>,p:LocationChangeProposal):Promise<LocationApplyEvidence|null>;
  // Existing canonical location writer must also update derived address/site
  // fields and advance the durable order revision; no payment/dispatch.
  write(q:Queryable,p:LocationChangeProposal):Promise<void>;
  verify(q:Queryable,s:Readonly<LocationDecisionScope>,p:LocationChangeProposal):Promise<LocationApplyPostEvidence|null>;
}
type Row={id:string;client_id:string;performer_id:string|null;status:string;service:string;
  lat:number|null;lng:number|null;zone_id:string;call_out_amount:number|null};
type ProposalRow={order_id:string;proposal_id:string;proposal_digest:string;order_revision:string;authority_epoch:string;
  proposal:LocationChangeProposal;event_count:number;retired_ms:string|null;applied_ms:string|null;expires_ms:string};
type EventRow={sequence:number;request_id:string;actor_id:string;role:string;action:string;proposal_digest:string;at_ms:string};
export type LocationApplyResult={kind:'blocked'}|{kind:'applied';proposalId:string};
const blocked={kind:'blocked'} as const;
const uuid=(v:unknown):v is string=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const hash=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const rev=(v:unknown):v is string=>typeof v==='string'&&/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,159}$/.test(v);
const key=(v:unknown):v is string=>typeof v==='string'&&/^[A-Za-z0-9][A-Za-z0-9_.:-]{7,99}$/.test(v);
function millis(v:unknown):number|null{
  if(typeof v!=='string'||!/^\d{1,16}$/.test(v))return null;
  const n=Number(v);return Number.isSafeInteger(n)&&n>=0&&n<=8_640_000_000_000_000?n:null;
}
async function clock(q:Queryable):Promise<number>{
  const n=millis((await q.one<{ms:string}>('select floor(extract(epoch from clock_timestamp())*1000)::text as ms'))?.ms);
  if(n===null)throw new Error('location_apply_clock_invalid');return n;
}
const fields='id,client_id,performer_id,status,service,lat,lng,zone_id,call_out_amount';
const same=(a:RoadLocation,b:RoadLocation)=>!!a&&!!b&&a.lat===b.lat&&a.lng===b.lng&&a.regionId===b.regionId&&a.zoneId===b.zoneId;
function matches(r:Row|null,p:LocationChangeProposal,loc:RoadLocation):boolean{
  return !!r&&!!loc&&r.id===p.orderId&&r.client_id===p.ownerId&&r.performer_id===p.performerId&&
    r.status===p.status&&r.service===p.service&&r.lat===loc.lat&&r.lng===loc.lng&&r.zone_id===loc.zoneId&&
    r.call_out_amount===p.oldCallOut;
}
function approvals(rows:EventRow[],p:LocationChangeProposal,now:number):LocationConsent[]|null{
  if(rows.length!==2)return null;
  const seen=new Set<string>(),out:LocationConsent[]=[];let last=p.issuedAtMs;
  for(let i=0;i<rows.length;i++){
    const r=rows[i],at=millis(r.at_ms);
    if(r.sequence!==i+1||!key(r.request_id)||seen.has(r.request_id)||r.action!=='approve'||
      (r.role!=='owner'&&r.role!=='performer')||r.actor_id!==(r.role==='owner'?p.ownerId:p.performerId)||
      r.proposal_digest!==p.digest||at===null||at<last||at>now||at>=p.expiresAtMs)return null;
    seen.add(r.request_id);last=at;
    out.push({actorId:r.actor_id,role:r.role,decision:'approve',proposalDigest:r.proposal_digest,decidedAtMs:at});
  }
  return out;
}

export class OrderLocationApplyGate {
  constructor(private db:Db,private adapters:LocationApplyAdapters,private enabled=false){}
  async apply(scope:LocationDecisionScope,digest:string):Promise<LocationApplyResult>{
    if(!this.enabled||this.db.driver!=='pg'||!scope||!uuid(scope.orderId)||!uuid(scope.proposalId)||
      !uuid(scope.actorId)||!hash(scope.sessionHash)||!hash(digest))return blocked;
    const s=Object.freeze({...scope});
    return this.db.tx<LocationApplyResult>(async q=>{
      const before=await q.one<Row>(`select ${fields} from orders where id=$1 and client_id=$2 for update`,[s.orderId,s.actorId]);
      if(!before||before.id!==s.orderId||before.client_id!==s.actorId||!uuid(before.performer_id)||
        before.performer_id===s.actorId)return blocked;
      const row=await q.one<ProposalRow>(`select order_id,proposal_id,proposal_digest,order_revision,authority_epoch,
        proposal,event_count,retired_ms::text,applied_ms::text,expires_ms::text from order_location_proposals
        where order_id=$1 and proposal_id=$2 for update`,[s.orderId,s.proposalId]);
      const p=row?.proposal;
      if(!row||!p||row.order_id!==s.orderId||row.proposal_id!==s.proposalId||p.orderId!==s.orderId||
        p.proposalId!==s.proposalId||p.ownerId!==s.actorId||p.digest!==digest||row.proposal_digest!==digest||
        !rev(row.order_revision)||p.orderRevision!==row.order_revision||!rev(row.authority_epoch)||
        row.retired_ms!==null||row.applied_ms!==null||row.event_count!==2||
        millis(row.expires_ms)!==p.expiresAtMs||p.oldCallOut!==p.newCallOut||!matches(before,p,p.previousLocation))return blocked;
      const live=await this.adapters.authorize(q,s,structuredClone(p));
      if(!live||live.ownerAuthorized!==true||live.actorId!==s.actorId||live.epoch!==row.authority_epoch||
        live.noFinancialChangeVerified!==true||!hash(live.financialDigest)||!live.order||!live.quote)return blocked;
      const financialDigest=live.financialDigest;
      const events=await q.query<EventRow>(`select sequence,request_id,actor_id,role,action,proposal_digest,at_ms::text
        from order_location_decisions where order_id=$1 and proposal_id=$2 order by sequence limit 4`,[s.orderId,s.proposalId]);
      const now=await clock(q),consents=approvals(events,p,now);
      if(!consents||locationChangeReadiness(p,live.order,live.quote,consents,now)!=='ready_for_transaction_review')return blocked;

      // No successful return after this call unless every postcondition holds;
      // throw to roll back canonical mutation and the applied marker together.
      await this.adapters.write(q,structuredClone(p));
      const after=await q.one<Row>(`select ${fields} from orders where id=$1 for update`,[s.orderId]);
      if(!matches(after,p,p.nextLocation))throw new Error('location_apply_order_mismatch');
      const final=await this.adapters.verify(q,s,structuredClone(p));
      const o=final?.order;
      if(!final||final.ownerAuthorized!==true||final.actorId!==s.actorId||final.epoch!==row.authority_epoch||
        final.noFinancialChangeVerified!==true||final.financialDigest!==financialDigest||
        !o||o.orderId!==p.orderId||o.ownerId!==p.ownerId||o.performerId!==p.performerId||
        o.status!==p.status||o.service!==p.service||!rev(o.revision)||o.revision===p.orderRevision||
        !same(o.location,p.nextLocation)||o.agreedCallOut!==p.newCallOut||o.standaloneRoadCall!==true)
        throw new Error('location_apply_postcondition_failed');
      const appliedAt=await clock(q);
      if(appliedAt<now||appliedAt>=p.expiresAtMs)throw new Error('location_apply_expired');
      const marked=await q.one<{proposal_id:string}>(`update order_location_proposals set applied_ms=$3
        where order_id=$1 and proposal_id=$2 and retired_ms is null and applied_ms is null
        and event_count=2 and expires_ms>$3 returning proposal_id`,[s.orderId,s.proposalId,appliedAt]);
      if(marked?.proposal_id!==s.proposalId)throw new Error('location_apply_marker_conflict');
      const end=await clock(q);
      if(end<appliedAt||end>=p.expiresAtMs)throw new Error('location_apply_expired');
      return {kind:'applied',proposalId:s.proposalId};
    });
  }
}
