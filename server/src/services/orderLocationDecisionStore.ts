import type {Db,Queryable} from '../db/index.ts';
import type {LocationChangeProposal,LocationOrderSnapshot,LocationTariffEvidence} from '../domain/orderLocationConsent.ts';
import {planLocationDecision,type LocationDecisionAuthority,type LocationDecisionCommand,
  type LocationDecisionEvent,type LocationDecisionResult} from '../domain/orderLocationDecisionHistory.ts';

export interface LocationDecisionScope {orderId:string;proposalId:string;actorId:string;sessionHash:string}
export interface LocationDecisionPolicyEvidence {
  authority:LocationDecisionAuthority;order:LocationOrderSnapshot;quote:LocationTariffEvidence;epoch:string;sessionExpiresAtMs:number;
}
/** Trusted server policy must lock live session, roles, membership, monotonic
 * authority epoch and canonical order/tariff evidence until commit. No external
 * effects; Db.tx may retry. The proposal argument is an independent copy. */
export type LocationDecisionPolicy=(q:Queryable,scope:Readonly<LocationDecisionScope>,
  proposal:LocationChangeProposal)=>Promise<LocationDecisionPolicyEvidence|null>;
type OrderRow={id:string;client_id:string;performer_id:string|null};
type ProposalRow={proposal_id:string;order_id:string;proposal_digest:string;order_revision:string;
  authority_epoch:string;proposal:LocationChangeProposal;event_count:number;retired_ms:string|null;applied_ms:string|null};
type EventRow={sequence:number;request_id:string;actor_id:string;role:LocationDecisionEvent['role'];
  action:LocationDecisionEvent['action'];proposal_digest:string;at_ms:string};
export type StoredLocationDecision=
  | {kind:'blocked'}
  | {kind:'recorded'|'duplicate';state:Exclude<LocationDecisionResult,{kind:'blocked'}>['state'];sequence:number};
const blocked={kind:'blocked'} as const;
const uuid=(v:unknown):v is string=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const hash=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const key=(v:unknown):v is string=>typeof v==='string'&&/^[A-Za-z0-9][A-Za-z0-9_.:-]{7,99}$/.test(v);
const revision=(v:unknown):v is string=>typeof v==='string'&&/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,159}$/.test(v);
function millis(v:unknown):number|null{
  if(typeof v!=='string'||!/^\d{1,16}$/.test(v))return null;
  const n=Number(v);
  return Number.isSafeInteger(n)&&n>=0&&n<=8_640_000_000_000_000?n:null;
}
async function clock(q:Queryable):Promise<number>{
  const row=await q.one<{ms:string}>('select floor(extract(epoch from clock_timestamp())*1000)::text as ms');
  const now=millis(row?.ms);
  if(now===null)throw new Error('location_decision_clock_invalid');
  return now;
}
function decode(row:EventRow):LocationDecisionEvent|null{
  const atMs=millis(row.at_ms);
  if(atMs===null||!uuid(row.actor_id)||!key(row.request_id)||!hash(row.proposal_digest))return null;
  return {sequence:row.sequence,requestId:row.request_id,actorId:row.actor_id,role:row.role,
    action:row.action,proposalDigest:row.proposal_digest,atMs};
}

export class OrderLocationDecisionStore {
  constructor(private db:Db,private policy:LocationDecisionPolicy,private enabled=false){}
  async record(scope:LocationDecisionScope,command:LocationDecisionCommand):Promise<StoredLocationDecision>{
    if(!this.enabled||this.db.driver!=='pg'||!scope||!uuid(scope.orderId)||!uuid(scope.proposalId)||
      !uuid(scope.actorId)||!hash(scope.sessionHash)||!command||!key(command.requestId)||
      !hash(command.proposalDigest)||!['approve','reject','cancel'].includes(command.action))return blocked;
    const s=Object.freeze({...scope}),c=Object.freeze({...command});
    return this.db.tx<StoredLocationDecision>(async q=>{
      // Every issuance/apply/decision writer must take this same order lock first.
      const o=await q.one<OrderRow>('select id,client_id,performer_id from orders where id=$1 and (client_id=$2 or performer_id=$2) for update',[s.orderId,s.actorId]);
      if(!o||o.id!==s.orderId||!uuid(o.client_id)||!uuid(o.performer_id)||o.client_id===o.performer_id||
        (s.actorId!==o.client_id&&s.actorId!==o.performer_id))return blocked;
      const row=await q.one<ProposalRow>(`select proposal_id,order_id,proposal_digest,order_revision,authority_epoch,proposal,event_count,retired_ms::text,applied_ms::text
        from order_location_proposals where order_id=$1 and proposal_id=$2 for update`,[s.orderId,s.proposalId]);
      const p=row?.proposal;
      if(!row||!p||typeof p!=='object'||row.order_id!==s.orderId||row.proposal_id!==s.proposalId||
        p.orderId!==s.orderId||p.proposalId!==s.proposalId||p.ownerId!==o.client_id||p.performerId!==o.performer_id||
        row.proposal_digest!==c.proposalDigest||p.digest!==row.proposal_digest||
        !revision(row.order_revision)||p.orderRevision!==row.order_revision||!revision(row.authority_epoch)||
        row.retired_ms!==null||row.applied_ms!==null||!Number.isInteger(row.event_count)||row.event_count<0||row.event_count>3)return blocked;
      const live=await this.policy(q,s,structuredClone(p));
      const role=s.actorId===o.client_id?'owner':'performer';
      if(!live||live.epoch!==row.authority_epoch||live.authority?.actorId!==s.actorId||
        live.authority.role!==role||!live.order||!live.quote)return blocked;
      const rows=await q.query<EventRow>(`select sequence,request_id,actor_id,role,action,proposal_digest,at_ms::text
        from order_location_decisions where order_id=$1 and proposal_id=$2 order by sequence limit 4`,[s.orderId,s.proposalId]);
      if(rows.length!==row.event_count)return blocked;
      const events:LocationDecisionEvent[]=[];
      for(const entry of rows){const e=decode(entry);if(!e)return blocked;events.push(e);}
      const now=await clock(q);
      if(!Number.isSafeInteger(live.sessionExpiresAtMs)||now>=live.sessionExpiresAtMs)return blocked;
      const result=planLocationDecision(p,live.order,live.quote,{complete:true,proposalId:p.proposalId,
        proposalDigest:p.digest,events},live.authority,c,now);
      if(result.kind==='blocked')return blocked;
      if(result.kind==='duplicate')return {kind:'duplicate',state:result.state,sequence:result.sequence};
      const e=result.event;
      const inserted=await q.one<{sequence:number}>(`insert into order_location_decisions
        (order_id,proposal_id,sequence,request_id,actor_id,role,action,proposal_digest,at_ms)
        values($1,$2,$3,$4,$5,$6,$7,$8,$9) returning sequence`,
        [s.orderId,s.proposalId,e.sequence,e.requestId,e.actorId,e.role,e.action,e.proposalDigest,e.atMs]);
      if(inserted?.sequence!==e.sequence)throw new Error('location_decision_insert_failed');
      const counted=await q.one<{event_count:number}>(`update order_location_proposals set event_count=event_count+1
        where order_id=$1 and proposal_id=$2 and event_count=$3 and retired_ms is null and applied_ms is null returning event_count`,
        [s.orderId,s.proposalId,row.event_count]);
      if(counted?.event_count!==e.sequence)throw new Error('location_decision_count_conflict');
      const after=await clock(q);
      // Throw after mutation so BOTH writes are rolled back, including on expiry.
      if(after<now||after>=p.expiresAtMs||after>=live.sessionExpiresAtMs)throw new Error('location_decision_expired_during_write');
      return {kind:'recorded',state:result.state,sequence:e.sequence};
    });
  }
}
