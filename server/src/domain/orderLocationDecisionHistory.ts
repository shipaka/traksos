import {locationChangeReadiness,type LocationChangeProposal,type LocationConsent,type LocationOrderSnapshot,type LocationTariffEvidence} from './orderLocationConsent.ts';

type Party='owner'|'performer';
type Action='approve'|'reject'|'cancel';
export type LocationDecisionState='pending'|'rejected'|'cancelled'|'ready_for_transaction_review';
export interface LocationDecisionCommand {
  requestId:string; proposalDigest:string; action:Action;
}
export interface LocationDecisionAuthority {
  // Produced by live server session/order authorization, never decoded from request JSON.
  verified:boolean; actorId:string; role:Party; orderId:string; orderRevision:string; proposalDigest:string;
}
export interface LocationDecisionEvent extends LocationDecisionCommand {
  sequence:number; actorId:string; role:Party; atMs:number;
}
export interface LocationDecisionHistory {
  // Canonical store must prove a complete, ordered stream under the same order lock.
  complete:boolean; proposalId:string; proposalDigest:string; events:readonly LocationDecisionEvent[];
}
export type LocationDecisionResult =
  | {kind:'blocked'}
  | {kind:'duplicate';state:LocationDecisionState;sequence:number}
  | {kind:'append_candidate';state:LocationDecisionState;event:LocationDecisionEvent};

const id=(v:unknown):v is string=>typeof v==='string'&&/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,159}$/.test(v);
const action=(v:unknown):v is Action=>v==='approve'||v==='reject'||v==='cancel';
const party=(v:unknown):v is Party=>v==='owner'||v==='performer';
const actor=(p:LocationChangeProposal,r:Party)=>r==='owner'?p.ownerId:p.performerId;
const blocked={kind:'blocked'} as const;

function foldHistory(p:LocationChangeProposal,o:LocationOrderSnapshot,q:LocationTariffEvidence,
  h:LocationDecisionHistory,a:LocationDecisionAuthority,now:number){
  if(locationChangeReadiness(p,o,q,[],now)==='blocked'||!h||h.complete!==true||
    h.proposalId!==p.proposalId||h.proposalDigest!==p.digest||!Array.isArray(h.events)||h.events.length>3||
    !a||a.verified!==true||!party(a.role)||a.actorId!==actor(p,a.role)||a.orderId!==p.orderId||
    a.orderRevision!==p.orderRevision||a.proposalDigest!==p.digest)return null;
  const seen=new Set<string>(),decisions:LocationConsent[]=[];
  let state:LocationDecisionState='pending',lastTime=p.issuedAtMs;
  const apply=(e:LocationDecisionEvent):boolean=>{
    if(state==='cancelled'||state==='rejected'||!e||!party(e.role)||e.actorId!==actor(p,e.role)||
      !id(e.requestId)||seen.has(e.requestId)||e.proposalDigest!==p.digest||!action(e.action)||
      !Number.isSafeInteger(e.atMs)||e.atMs<lastTime||e.atMs>now||e.atMs>=p.expiresAtMs)return false;
    if(e.action==='cancel'){
      // Either current party may withdraw before the separate application transaction.
      state='cancelled';
    }else{
      if(state!=='pending')return false;
      const decision:LocationConsent={actorId:e.actorId,role:e.role,decision:e.action,
        proposalDigest:e.proposalDigest,decidedAtMs:e.atMs};
      const next=locationChangeReadiness(p,o,q,[...decisions,decision],now);
      if(next==='blocked')return false;
      decisions.push(decision);
      state=next;
    }
    seen.add(e.requestId);
    lastTime=e.atMs;
    return true;
  };
  for(let i=0;i<h.events.length;i++){
    const e=h.events[i];
    if(!e||e.sequence!==i+1||!apply(e))return null;
  }
  return {apply,state:()=>state,decisions};
}

/** Current positive-only read. Uses the identical event fold as command
 * planning, never creates a synthetic decision or changes the history. */
export function reviewLocationDecisionHistory(p:LocationChangeProposal,o:LocationOrderSnapshot,q:LocationTariffEvidence,
  h:LocationDecisionHistory,a:LocationDecisionAuthority,now:number){
  const folded=foldHistory(p,o,q,h,a,now);
  if(!folded)return blocked;
  return {kind:'reviewed' as const,state:folded.state(),
    ownerApproved:folded.decisions.some(d=>d.role==='owner'&&d.decision==='approve'),
    performerApproved:folded.decisions.some(d=>d.role==='performer'&&d.decision==='approve')};
}

// Evaluate one command against a trusted current snapshot and complete event stream.
export function planLocationDecision(p:LocationChangeProposal,o:LocationOrderSnapshot,q:LocationTariffEvidence,
  h:LocationDecisionHistory,a:LocationDecisionAuthority,c:LocationDecisionCommand,now:number):LocationDecisionResult{
  if(!c||!id(c.requestId)||!p||c.proposalDigest!==p.digest||!action(c.action))return blocked;
  const folded=foldHistory(p,o,q,h,a,now);
  if(!folded)return blocked;
  const previous=h.events.find(e=>e.requestId===c.requestId);
  if(previous){
    if(previous.actorId!==a.actorId||previous.role!==a.role||previous.action!==c.action)return blocked;
    return {kind:'duplicate',state:folded.state(),sequence:previous.sequence};
  }
  const event:LocationDecisionEvent={sequence:h.events.length+1,requestId:c.requestId,
    proposalDigest:p.digest,action:c.action,actorId:a.actorId,role:a.role,atMs:now};
  if(!folded.apply(event))return blocked;
  return {kind:'append_candidate',state:folded.state(),event};
}
