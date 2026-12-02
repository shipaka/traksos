import type {Db,Queryable} from '../db/index.ts';
import type {LocationChangeProposal,RoadLocation} from '../domain/orderLocationConsent.ts';
import {reviewLocationDecisionHistory,type LocationDecisionEvent,type LocationDecisionState} from '../domain/orderLocationDecisionHistory.ts';
import type {LocationIssueScope} from './orderLocationProposalStore.ts';
import type {LocationDecisionPolicy} from './orderLocationDecisionStore.ts';

type OrderRow={id:string;client_id:string;performer_id:string|null};
type ProposalRow={order_id:string;proposal_id:string;proposal_digest:string;order_revision:string;authority_epoch:string;
  proposal:LocationChangeProposal;event_count:number;retired_ms:string|null;applied_ms:string|null;expires_ms:string};
type EventRow={sequence:number;request_id:string;actor_id:string;role:LocationDecisionEvent['role'];
  action:LocationDecisionEvent['action'];proposal_digest:string;at_ms:string};
export type LocationCurrentView={kind:'unavailable'}|{kind:'current';proposalId:string;proposalDigest:string;
  role:'owner'|'performer';state:LocationDecisionState;ownerApproved:boolean;performerApproved:boolean;
  previousLocation:RoadLocation;nextLocation:RoadLocation;oldCallOut:number;newCallOut:number;currency:'RUB';
  expiresAtMs:number;observedAtMs:number;canApproveOrReject:boolean;canCancel:boolean;canApply:false};
const unavailable={kind:'unavailable'} as const;
const uuid=(v:unknown):v is string=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const hash=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const key=(v:unknown):v is string=>typeof v==='string'&&/^[A-Za-z0-9][A-Za-z0-9_.:-]{7,99}$/.test(v);
const rev=(v:unknown):v is string=>typeof v==='string'&&/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,159}$/.test(v);
function ms(v:unknown):number|null{
  if(typeof v!=='string'||!/^\d{1,16}$/.test(v))return null;
  const n=Number(v);return Number.isSafeInteger(n)&&n>=0&&n<=8_640_000_000_000_000?n:null;
}
async function clock(q:Queryable):Promise<number|null>{
  return ms((await q.one<{ms:string}>('select floor(extract(epoch from clock_timestamp())*1000)::text as ms'))?.ms);
}
const point=(p:RoadLocation):RoadLocation=>({lat:p.lat,lng:p.lng,regionId:p.regionId,zoneId:p.zoneId});
/** Positive-only current advisory view. No historical ACL, raw sessions,
 * user identifiers, financial rows, mutations or apply capability. */
export class OrderLocationReadStore {
  constructor(private db:Db,private policy:LocationDecisionPolicy,private enabled=false){}
  async read(scope:LocationIssueScope):Promise<LocationCurrentView>{
    if(!this.enabled||this.db.driver!=='pg'||!scope||!uuid(scope.orderId)||!uuid(scope.actorId)||!hash(scope.sessionHash))return unavailable;
    const s=Object.freeze({...scope});
    return this.db.tx<LocationCurrentView>(async q=>{
      const o=await q.one<OrderRow>('select id,client_id,performer_id from orders where id=$1 and (client_id=$2 or performer_id=$2) for update',[s.orderId,s.actorId]);
      if(!o||o.id!==s.orderId||!uuid(o.client_id)||!uuid(o.performer_id)||o.client_id===o.performer_id||
        (s.actorId!==o.client_id&&s.actorId!==o.performer_id))return unavailable;
      const row=await q.one<ProposalRow>(`select order_id,proposal_id,proposal_digest,order_revision,authority_epoch,
        proposal,event_count,retired_ms::text,applied_ms::text,expires_ms::text from order_location_proposals
        where order_id=$1 and retired_ms is null and applied_ms is null for update`,[s.orderId]);
      const p=row?.proposal;
      if(!row||!p||!uuid(row.proposal_id)||p.proposalId!==row.proposal_id||row.order_id!==s.orderId||
        p.orderId!==s.orderId||p.ownerId!==o.client_id||p.performerId!==o.performer_id||
        !hash(row.proposal_digest)||p.digest!==row.proposal_digest||!rev(row.order_revision)||p.orderRevision!==row.order_revision||
        !rev(row.authority_epoch)||row.retired_ms!==null||row.applied_ms!==null||ms(row.expires_ms)!==p.expiresAtMs||
        !Number.isInteger(row.event_count)||row.event_count<0||row.event_count>3)return unavailable;
      const live=await this.policy(q,Object.freeze({...s,proposalId:p.proposalId}),structuredClone(p));
      const role=s.actorId===o.client_id?'owner':'performer';
      if(!live||live.epoch!==row.authority_epoch||live.authority?.actorId!==s.actorId||live.authority.role!==role||
        !live.order||!live.quote||!Number.isSafeInteger(live.sessionExpiresAtMs))return unavailable;
      const rows=await q.query<EventRow>(`select sequence,request_id,actor_id,role,action,proposal_digest,at_ms::text
        from order_location_decisions where order_id=$1 and proposal_id=$2 order by sequence limit 4`,[s.orderId,p.proposalId]);
      if(rows.length!==row.event_count)return unavailable;
      const events:LocationDecisionEvent[]=[];
      for(const r of rows){
        const atMs=ms(r.at_ms);
        if(atMs===null||!uuid(r.actor_id)||!key(r.request_id)||!hash(r.proposal_digest))return unavailable;
        events.push({sequence:r.sequence,requestId:r.request_id,actorId:r.actor_id,role:r.role,action:r.action,proposalDigest:r.proposal_digest,atMs});
      }
      const now=await clock(q);
      if(now===null||now>=live.sessionExpiresAtMs)return unavailable;
      const result=reviewLocationDecisionHistory(p,live.order,live.quote,{complete:true,proposalId:p.proposalId,proposalDigest:p.digest,events},live.authority,now);
      if(result.kind==='blocked')return unavailable;
      const active=result.state==='pending'||result.state==='ready_for_transaction_review';
      const approved=role==='owner'?result.ownerApproved:result.performerApproved;
      return {kind:'current',proposalId:p.proposalId,proposalDigest:p.digest,role,state:result.state,
        ownerApproved:result.ownerApproved,performerApproved:result.performerApproved,
        previousLocation:point(p.previousLocation),nextLocation:point(p.nextLocation),oldCallOut:p.oldCallOut,
        newCallOut:p.newCallOut,currency:'RUB',expiresAtMs:p.expiresAtMs,observedAtMs:now,
        canApproveOrReject:result.state==='pending'&&!approved,canCancel:active,canApply:false};
    });
  }
}
