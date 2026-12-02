import { decodeQuoteView, visibleQuote, sameQuoteContext, type QuoteContext, type QuoteLease, type QuoteView } from './consultSpecialtyQuoteView.ts';

export type ConsentBody=Readonly<{vehicleId:string|null;quoteId:string;specialty:string;tariffRevision:string;total:number;accepted:true}>;
export type ReservedConsentBody=Readonly<ConsentBody & {termsRevision:string}>;
export type ReceiptScope=Readonly<{actorId:string;clientId:string}>;
export type PendingConsent=Readonly<{scope:ReceiptScope;body:ConsentBody}>;
export type RecordedConsent=Readonly<{kind:'recorded';orderId:string}>;
export type ConsentOutcome=RecordedConsent|{kind:'unknown'|'blocked'};
/** Trusted parent capability for the complete, server-bound order terms
 * (description, vehicle, payment method, offer revision, price, etc.).
 * A displayed price alone MUST NOT produce this capability. */
export type ReviewedTerms=Readonly<{context:QuoteContext;scope:ReceiptScope;quoteId:string;termsRevision:string;approved:true}>;
/** Durable implementation required BEFORE enabling. reserve must atomically
 * establish an actor-wide unresolved fence across tabs/reloads/sessions;
 * false means no reservation, errors may mean it was reserved.
 * Never save tokens or unapproved full form data. Only the exact receipt
 * proof and authorized scope. No timeout/negative lookup may clear it.
 * A positive receipt can be cleared only by a separate canonical handoff. */
export interface PendingConsultJournal {
  reserve(p:PendingConsent,termsRevision:string):Promise<boolean>;
  read(scope:ReceiptScope):Promise<unknown>;
}
export interface ConsentFlowDeps {
  journal:PendingConsultJournal;
  currentTerms:()=>ReviewedTerms|null;
  currentReceiptScope:()=>ReceiptScope|null;
  /** A nonpersistent canonical session marker, not a stored bearer. */
  sessionMarker:()=>string|null;
  active:()=>boolean;
  wallNow:()=>number;
  monoNow:()=>number;
  post:(path:string,body:ConsentBody|ReservedConsentBody)=>Promise<unknown>;
}
const uuid=(x:unknown):x is string=>typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(x);
const record=(x:unknown):x is Record<string,unknown>=>x!==null&&typeof x==='object'&&!Array.isArray(x);
const exact=(b:Record<string,unknown>,keys:string[])=>Object.keys(b).length===keys.length&&keys.every(k=>Object.hasOwn(b,k));
const sameScope=(a:ReceiptScope|null,b:ReceiptScope)=>!!a&&a.actorId===b.actorId&&a.clientId===b.clientId;
const validScope=(s:ReceiptScope)=>uuid(s.actorId)&&uuid(s.clientId);
const sameTerms=(a:ReviewedTerms|null,b:ReviewedTerms)=>!!a&&a.approved===true&&b.approved===true&&sameScope(a.scope,b.scope)&&
  a.quoteId===b.quoteId&&a.termsRevision===b.termsRevision&&sameQuoteContext(a.context,b.context);
const unknown=():ConsentOutcome=>({kind:'unknown'});
const blocked=():ConsentOutcome=>({kind:'blocked'});
export function consentBody(q:QuoteView):ConsentBody{
  return Object.freeze({vehicleId:q.vehicleId,quoteId:q.quoteId,specialty:q.specialty,tariffRevision:q.tariffRevision,total:q.total,accepted:true});
}
export function decodePendingConsent(raw:unknown,scope:ReceiptScope):PendingConsent|null{
  if(!validScope(scope)||!record(raw)||!exact(raw,['scope','body'])||!record(raw.scope)||!exact(raw.scope,['actorId','clientId'])||
     raw.scope.actorId!==scope.actorId||raw.scope.clientId!==scope.clientId||!record(raw.body)||
     !exact(raw.body,['vehicleId','quoteId','specialty','tariffRevision','total','accepted']))return null;
  const b=raw.body;
  if(!(b.vehicleId===null||uuid(b.vehicleId))||!uuid(b.quoteId)||typeof b.specialty!=='string'||!/^[a-z][a-z0-9_-]{0,63}$/.test(b.specialty)||
     typeof b.tariffRevision!=='string'||!b.tariffRevision.trim()||b.tariffRevision.length>128||
     typeof b.total!=='number'||!Number.isInteger(b.total)||b.total<=0||b.total>2147483647||b.accepted!==true||
     (scope.actorId!==scope.clientId&&b.vehicleId===null))return null;
  return Object.freeze({scope:Object.freeze({...scope}),body:Object.freeze({vehicleId:b.vehicleId,quoteId:b.quoteId,
    specialty:b.specialty,tariffRevision:b.tariffRevision,total:b.total,accepted:true})});
}
export function decodeRecordedConsent(raw:unknown):RecordedConsent|null{
  return record(raw)&&exact(raw,['kind','orderId'])&&raw.kind==='recorded'&&uuid(raw.orderId)
    ?{kind:'recorded',orderId:raw.orderId}:null;
}
/** Root-owned coordinator, retained across component remounts. All calls
 * explicit, no auto replay, no legacy checkout, no automatic fence removal. */
export class ConsultSpecialtyConsentFlow{
  private busy=false;
  constructor(private deps:ConsentFlowDeps,private enabled=false){}
  async submit(lease:QuoteLease,terms:ReviewedTerms,checked:boolean,skewMs:number):Promise<ConsentOutcome>{
    if(!this.enabled||this.busy||checked!==true)return blocked();
    this.busy=true;
    let reserved=false, attemptedReservation=false;
    try{
      const d=this.deps,session=d.sessionMarker();
      const t=structuredClone(terms), l=structuredClone(lease);
      const q=decodeQuoteView({kind:'quote',...l.quote},t.context);
      const live=()=>d.active()&&!!session&&d.sessionMarker()===session&&session===t.context.sessionMarker&&
        sameTerms(d.currentTerms(),t)&&sameScope(d.currentReceiptScope(),t.scope)&&
        !!visibleQuote(l,t.context,d.wallNow(),d.monoNow(),skewMs);
      if(!q||!validScope(t.scope)||t.scope.actorId!==t.context.actorId||t.quoteId!==q.quoteId||
         t.approved!==true||typeof t.termsRevision!=='string'||!t.termsRevision.trim()||t.termsRevision.length>128||!live())return blocked();
      const pending=decodePendingConsent({scope:t.scope,body:consentBody(q)},t.scope);
      if(!pending)return blocked();
      attemptedReservation=true;
      reserved=await d.journal.reserve(pending,t.termsRevision)===true;
      if(!reserved)return blocked();
      // An interrupted reserve/send leaves the fence in place, even when
      // no request was actually sent. No client-side negative proof.
      if(!live())return unknown();
      const raw=await d.post('/api/consult/specialty/consent',Object.freeze({...pending.body,termsRevision:t.termsRevision}));
      if(!d.active()||d.sessionMarker()!==session||!sameScope(d.currentReceiptScope(),t.scope)||!sameTerms(d.currentTerms(),t))return unknown();
      return decodeRecordedConsent(raw)??unknown();
    }catch{return attemptedReservation||reserved?unknown():blocked();}
    finally{this.busy=false;}
  }
  async recover():Promise<ConsentOutcome>{
    if(!this.enabled||this.busy)return blocked();
    this.busy=true;
    try{
      const d=this.deps,session=d.sessionMarker(),scope=d.currentReceiptScope();
      if(!scope||!validScope(scope)||!session||!d.active())return blocked();
      const stable=Object.freeze({...scope});
      const live=()=>d.active()&&d.sessionMarker()===session&&sameScope(d.currentReceiptScope(),stable);
      const pending=decodePendingConsent(await d.journal.read(stable),stable);
      if(!pending||!live())return unknown();
      const raw=await d.post('/api/consult/specialty/receipt',pending.body);
      if(!live())return unknown();
      return decodeRecordedConsent(raw)??unknown();
    }catch{return unknown();}
    finally{this.busy=false;}
  }
}
