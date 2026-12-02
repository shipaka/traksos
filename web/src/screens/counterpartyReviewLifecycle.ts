import {counterpartyContextValid,decodeCounterpartyReview,COUNTERPARTY_REVIEW_DISPLAY_MS,
  type CounterpartyReviewContext,type CounterpartyReviewEnvelope} from './counterpartyReviewView.ts';

export type CounterpartyReviewGrant=Omit<CounterpartyReviewContext,'requestGeneration'>;
export type ReviewClock=Readonly<{wall:number;mono:number}>;
export interface CounterpartyReviewRequest {
  readonly documentId:string;
  readonly signal:AbortSignal;
  readonly generation:string;
}
export interface CounterpartyReviewState {
  context:CounterpartyReviewContext;
  envelope:CounterpartyReviewEnvelope|null;
  pending:boolean;
  busy:boolean;
}
const MAX_RETIRED=256;
const MAX_GRANT_MS=15*60_000; // provisional, matches candidate server grant cap
const key=(g:CounterpartyReviewGrant)=>JSON.stringify([g.documentId,g.sessionGeneration,g.grantGeneration]);
const validClock=(c:ReviewClock)=>Number.isSafeInteger(c.wall)&&Number.isFinite(c.mono)&&c.mono>=0;

/** One instance per mounted private workspace. Parent grants are not issued here.
 * Never re-use a retired grant. Non-cooperative transport retains its slot until
 * it actually settles, even if its response has been invalidated.
 */
export class CounterpartyReviewLifecycle {
  private grant:Readonly<CounterpartyReviewGrant>|null=null;
  private retired=new Set<string>();
  private disabled=false;
  private last:ReviewClock|null=null;
  private deadline=0;
  private serial=0;
  private active:{request:CounterpartyReviewRequest;controller:AbortController;grant:Readonly<CounterpartyReviewGrant>}|null=null;
  private envelope:CounterpartyReviewEnvelope|null=null;
  private receivedMono=0;
  private retire(g:CounterpartyReviewGrant):void{
    // Validate identity even when permission is denied or its clock/expiry is unusable.
    if(!counterpartyContextValid({...g,allowed:true,expiresAtMs:1,requestGeneration:'idle'},0))return;
    if(this.disabled)return;
    this.retired.add(key(g));
    if(this.retired.size>=MAX_RETIRED)this.disabled=true;
  }
  invalidate():void{
    if(this.grant)this.retire(this.grant);
    this.grant=null;this.envelope=null;
    this.active?.controller.abort();
  }
  private tick(c:ReviewClock):boolean{
    if(!validClock(c)||this.last&&(c.wall<this.last.wall||c.mono<this.last.mono)){
      this.invalidate();return false;
    }
    this.last={...c};
    if(this.grant&&(c.wall>=this.grant.expiresAtMs||c.mono>=this.deadline))this.invalidate();
    if(this.envelope&&(c.mono-this.receivedMono>=COUNTERPARTY_REVIEW_DISPLAY_MS||
      c.wall-this.envelope.receivedAtMs>=COUNTERPARTY_REVIEW_DISPLAY_MS))this.envelope=null;
    return !this.disabled;
  }
  sync(g:CounterpartyReviewGrant|null,c:ReviewClock,available:boolean):void{
    if(!this.tick(c)||!available||!g||!counterpartyContextValid({...g,requestGeneration:'idle'},c.wall)||
        g.expiresAtMs-c.wall>MAX_GRANT_MS){
      this.invalidate();
      if(g)this.retire(g);
      return;
    }
    if(this.grant&&key(this.grant)===key(g)){
      // A grant generation cannot silently extend/change its expiry.
      if(this.grant.expiresAtMs!==g.expiresAtMs)this.invalidate();
      return;
    }
    this.invalidate();
    if(this.disabled||this.retired.has(key(g)))return;
    this.grant=Object.freeze({...g});
    this.deadline=c.mono+(g.expiresAtMs-c.wall);
  }
  begin(c:ReviewClock):CounterpartyReviewRequest|null{
    if(!this.tick(c)||!this.grant||this.active)return null;
    if(this.serial>=Number.MAX_SAFE_INTEGER){this.invalidate();this.disabled=true;return null;}
    this.envelope=null;
    const controller=new AbortController();
    const request=Object.freeze({documentId:this.grant.documentId,signal:controller.signal,generation:String(++this.serial)});
    this.active={request,controller,grant:this.grant};
    return request;
  }
  finish(request:CounterpartyReviewRequest,payload:unknown,c:ReviewClock):boolean{
    const active=this.active;
    if(!active||active.request!==request)return false;
    const current=this.tick(c);
    this.active=null;
    if(!current||request.signal.aborted||!this.grant||active.grant!==this.grant||
      request.documentId!==this.grant.documentId)return false;
    const context={...this.grant,requestGeneration:request.generation};
    const envelope={documentId:context.documentId,sessionGeneration:context.sessionGeneration,
      grantGeneration:context.grantGeneration,requestGeneration:request.generation,receivedAtMs:c.wall,payload};
    if(!decodeCounterpartyReview(context,envelope,c.wall)){this.invalidate();return false;}
    try{
      // Retain a private snapshot, not mutable objects owned by the transport.
      const copy=structuredClone(envelope);
      if(!decodeCounterpartyReview(context,copy,c.wall)){this.invalidate();return false;}
      this.envelope=copy;this.receivedMono=c.mono;
      return true;
    }catch{this.invalidate();return false;}
  }
  fail(request:CounterpartyReviewRequest):void{
    if(this.active?.request!==request)return;
    const obsolete=request.signal.aborted;
    this.active=null;
    if(!obsolete)this.invalidate();
  }
  snapshot(c:ReviewClock):CounterpartyReviewState|null{
    if(!this.tick(c)||!this.grant)return null;
    const context={...this.grant,requestGeneration:String(this.serial)};
    if(this.envelope&&!decodeCounterpartyReview(context,this.envelope,c.wall))this.envelope=null;
    return {context,envelope:this.envelope?structuredClone(this.envelope):null,pending:!!this.active&&!this.active.request.signal.aborted,busy:!!this.active};
  }
}
