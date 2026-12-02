import {isStoQuoteFresh,sameStoQuoteScope,validStoQuoteScope,type StoQuoteScope,type StoQuoteView} from './stoCatalogQuoteView.ts';

export type StoQuoteDecision='accepted'|'rejected';
export type StoQuoteDecisionBody=Readonly<{centerId:string;version:number;fingerprint:string;decision:StoQuoteDecision}>;
export type StoQuoteDecisionBasis=Readonly<{scope:StoQuoteScope;value:StoQuoteView;receivedAt:number}>;
type Pending=Readonly<{scope:StoQuoteScope;body:StoQuoteDecisionBody;attempt:number;phase:'sending'|'uncertain'|'confirmed';confirmedAt:number|null}>;
const fingerprint=(v:unknown)=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);

export function makeStoQuoteDecision(scope:StoQuoteScope,basis:StoQuoteDecisionBasis,now:number,
  decision:StoQuoteDecision,confirmed:boolean):StoQuoteDecisionBody {
  const v=basis.value;
  if(!validStoQuoteScope(scope)||scope.side!=='customer'||!sameStoQuoteScope(scope,basis.scope)||
    !isStoQuoteFresh(basis.receivedAt,now)||v.kind!=='catalog'||v.centerId!==scope.centerId||v.bookingId!==scope.bookingId||
    v.status!=='sent'||v.decisionAvailable!==true||!['arrived','diagnostics','in_work','waiting_part','agreeing','ready'].includes(v.bookingStatus)||
    !Number.isSafeInteger(v.version)||v.version<1||!fingerprint(v.fingerprint)||
    (decision!=='accepted'&&decision!=='rejected')||confirmed!==true)throw Error('Quote decision unavailable');
  return Object.freeze({centerId:scope.centerId,version:v.version,fingerprint:v.fingerprint,decision});
}
function ackMatches(ack:unknown,p:Pending){
  if(!ack||typeof ack!=='object'||Array.isArray(ack))return false;
  const a=ack as Record<string,unknown>;
  return a.centerId===p.scope.centerId&&a.bookingId===p.scope.bookingId&&a.version===p.body.version&&
    a.fingerprint===p.body.fingerprint&&a.status===p.body.decision;
}
/** Parent-owned, not component-owned. Never persist credentials or resend
 * automatically. One outstanding decision across mounted cards. */
export class StoQuoteDecisionCoordinator{
  private current:Pending|null=null;
  private serial=0;
  private listeners=new Set<()=>void>();
  snapshot=()=>this.current;
  subscribe=(listener:()=>void)=>{this.listeners.add(listener);return ()=>{this.listeners.delete(listener);};};
  private set(p:Pending|null){this.current=p?Object.freeze(p):null;this.listeners.forEach(fn=>fn());}
  begin(scope:StoQuoteScope,basis:StoQuoteDecisionBasis,now:number,decision:StoQuoteDecision,confirmed:boolean){
    if(this.current)throw Error('Unresolved quote decision');
    const body=makeStoQuoteDecision(scope,basis,now,decision,confirmed);
    const p:Pending={scope:Object.freeze({...scope}),body,attempt:++this.serial,phase:'sending',confirmedAt:null};
    this.set(p);return p;
  }
  retry(scope:StoQuoteScope,confirmed:boolean){
    const p=this.current;
    if(!p||p.phase!=='uncertain'||!sameStoQuoteScope(scope,p.scope)||confirmed!==true)
      throw Error('Exact retry unavailable');
    const next:Pending={...p,attempt:++this.serial,phase:'sending'};
    this.set(next);return next;
  }
  uncertain(attempt:number){
    const p=this.current;
    if(p?.attempt===attempt&&p.phase==='sending')this.set({...p,phase:'uncertain'});
  }
  settle(attempt:number,ack:unknown,now:number){
    const p=this.current;
    if(!p||p.attempt!==attempt||p.phase!=='sending')return false;
    if(!ackMatches(ack,p)||!Number.isFinite(now)||now<0){this.uncertain(attempt);return false;}
    this.set({...p,phase:'confirmed',confirmedAt:now});return true;
  }
  reconcile(scope:StoQuoteScope,basis:StoQuoteDecisionBasis,now:number){
    const p=this.current,v=basis.value;
    if(!p||p.phase!=='confirmed'||p.confirmedAt===null||!sameStoQuoteScope(scope,p.scope)||
      !sameStoQuoteScope(scope,basis.scope)||basis.receivedAt<p.confirmedAt||!isStoQuoteFresh(basis.receivedAt,now)||
      v.kind!=='catalog'||v.centerId!==scope.centerId||v.bookingId!==scope.bookingId||v.version!==p.body.version||
      v.fingerprint!==p.body.fingerprint||v.status!==p.body.decision)return false;
    this.set(null);return true;
  }
}
