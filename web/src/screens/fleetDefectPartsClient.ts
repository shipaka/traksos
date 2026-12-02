import {decodePartsView,samePartsGrant,type PartsGrant,type PartsEnvelope} from './fleetDefectPartsView.ts';

import {decodeReceiptPage,normalizeReceiptFilter,sameReceiptGrant,type ReceiptGrant,type ReceiptFilter,type ReceiptEnvelope} from './fleetDefectPartsReceiptModel.ts';

export type Selection=Readonly<{lineId:string;defectId:string;catalogPartId:string;article:string;quantity:number}>;
type Scope=Readonly<Pick<PartsGrant,'organizationId'|'vehicleId'|'sheetId'|'revision'>>;
export type EvidenceIntent=Readonly<{grant:PartsGrant;intentId:string;requestId:string;previousId:string|null;selection:Selection}>;
export type PreparedEvidenceIssue=Readonly<{grant:PartsGrant;serial:number;body:Readonly<{requestId:string;previousId:string|null;selection:Selection;action:'review'|'withdraw'}>}>;
export type EvidenceReceipt=Readonly<{sheetId:string;revision:number;requestId:string;eventId:string;replayed:boolean}>;
type Pending=Readonly<{grant:PartsGrant;path:string;body:string;requestId:string}>;
type Post=(path:string,body:unknown)=>Promise<unknown>;
type Environment={post:Post;isCurrent:(grant:PartsGrant)=>boolean;online:()=>boolean;now:()=>number;newId:()=>string};
const uuid=(v:unknown):v is string=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const id=(v:unknown):v is string=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,100}$/.test(v);
const exact=(v:unknown,keys:string[]):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v)&&
  Object.keys(v).length===keys.length&&keys.every(k=>Object.prototype.hasOwnProperty.call(v,k));
function normalize(v:unknown):Selection{
  if(!exact(v,['lineId','defectId','catalogPartId','article','quantity'])||
    ![v.lineId,v.defectId,v.catalogPartId].every(id)||typeof v.article!=='string'||
    !v.article.trim()||v.article.trim().length>160||typeof v.quantity!=='number'||
    !Number.isInteger(v.quantity)||v.quantity<1||v.quantity>10000)throw Error('invalid_selection');
  return Object.freeze({lineId:v.lineId as string,defectId:v.defectId as string,
    catalogPartId:v.catalogPartId as string,article:v.article.trim(),quantity:v.quantity});
}
function selectionList(raw:readonly Selection[]){
  if(!Array.isArray(raw)||raw.length>200)throw Error('invalid_selection');
  const items=raw.map(normalize);
  if(new Set(items.map(l=>l.lineId)).size!==items.length)throw Error('duplicate_line');
  return items;
}
function root(s:Scope){
  if(![s.organizationId,s.vehicleId,s.sheetId].every(uuid)||!Number.isInteger(s.revision)||
    s.revision<1||s.revision>10000)throw Error('invalid_scope');
  return '/api/fleet/organizations/'+s.organizationId+'/vehicles/'+s.vehicleId+'/defect-sheets/'+s.sheetId+'/parts';
}
function sameScope(a:PartsGrant,b:PartsGrant){
  // A new display generation may recover the same in-memory request only
  // under the exact same authenticated session and revision, with live rights.
  return a.accountId===b.accountId&&a.sessionEpoch===b.sessionEpoch&&
    a.organizationId===b.organizationId&&a.vehicleId===b.vehicleId&&a.sheetId===b.sheetId&&a.revision===b.revision;
}
function readReceipt(raw:unknown,p:Pending):EvidenceReceipt{
  if(!exact(raw,['sheetId','revision','requestId','eventId','replayed'])||
    raw.sheetId!==p.grant.sheetId||raw.revision!==p.grant.revision||
    raw.requestId!==p.requestId||!uuid(raw.eventId)||typeof raw.replayed!=='boolean')throw Error('invalid_receipt');
  return {sheetId:raw.sheetId,revision:raw.revision,requestId:raw.requestId,eventId:raw.eventId,replayed:raw.replayed};
}
export class FleetDefectPartsClient{
  private generation=0;
  private receiptGeneration=0;
  private pending:Pending|null=null;
  private busy=false;
  constructor(private readonly env:Environment){}
  // Owner retains this controller for the authenticated workspace; never
  // reuse for another account/session. Invalidation fences late reads and
  // receipts, but does not erase an ambiguous write within that workspace.
  invalidate(){this.generation++;this.receiptGeneration++;}
  get hasUnresolvedEvidence(){return this.pending!==null;}
  get sending(){return this.busy;}
  private live(g:PartsGrant){
    return samePartsGrant(g,g)&&this.env.isCurrent(g)&&this.env.online();
  }
  async preview(grant:PartsGrant,raw:readonly Selection[]):Promise<PartsEnvelope>{
    const g=Object.freeze({...grant}),path=root(g)+'/preview',items=selectionList(raw);
    if(!this.live(g)||this.pending||this.busy)throw Error('parts_unavailable');
    const serial=++this.generation;
    const rawResponse=await this.env.post(path,{expectedRevision:g.revision,selections:items});
    if(serial!==this.generation||!this.live(g)||this.pending||this.busy)throw Error('obsolete_preview');
    if(!exact(rawResponse,['organizationId','vehicleId','sheetId','revision','canRequestReview','projection','demand'])||
      rawResponse.organizationId!==g.organizationId||rawResponse.vehicleId!==g.vehicleId||
      rawResponse.sheetId!==g.sheetId||rawResponse.revision!==g.revision||
      rawResponse.canRequestReview!==g.canRequestReview)throw Error('preview_scope_changed');
    const envelope:PartsEnvelope={grant:g,receivedAt:this.env.now(),
      projection:structuredClone(rawResponse.projection),demand:structuredClone(rawResponse.demand)};
    const view=decodePartsView(g,envelope,this.env.now());
    if(!view||view.lines.length!==items.length)throw Error('invalid_preview');
    const byId=new Map(items.map(l=>[l.lineId,l]));
    for(const l of view.lines){
      const x=byId.get(l.lineId);
      if(!x||x.defectId!==l.defectId||x.catalogPartId!==l.catalogPartId||
        x.article!==l.article||x.quantity!==l.quantity)throw Error('invalid_preview');
    }
    return envelope;
  }
  // Historical receipts are read-only and use separate authority. They
  // never clear the unresolved write, even on an exact observed match.
  async readReceipts(grant:ReceiptGrant,raw:ReceiptFilter,isReceiptCurrent:(g:ReceiptGrant)=>boolean):Promise<ReceiptEnvelope>{
    const g=Object.freeze({scope:Object.freeze({...grant.scope}),canReadReceipts:grant.canReadReceipts});
    const live=()=>sameReceiptGrant(g,g)&&this.live(g.scope)&&isReceiptCurrent(g);
    if(!live()||this.busy)throw Error('receipts_unavailable');
    const filter=normalizeReceiptFilter(raw),path=root(g.scope)+'/receipts';
    const serial=++this.receiptGeneration,writeSerial=this.generation;
    const response=await this.env.post(path,{expectedRevision:g.scope.revision,...filter});
    if(serial!==this.receiptGeneration||writeSerial!==this.generation||!live()||this.busy)
      throw Error('obsolete_receipt_page');
    return Object.freeze({grant:g,receivedAt:this.env.now(),page:decodeReceiptPage(g,filter,response)});
  }
  // Prepare once, before the independent server issuer. Retain the same
  // immutable object for explicit issuance retry; do not generate a new ID
  // just because a response was lost. This does not call an issuance API.
  prepareIntent(grant:PartsGrant,raw:Selection,previousId:string|null,action:'review'|'withdraw',explicitlyConfirmed:boolean):PreparedEvidenceIssue{
    if(this.pending||this.busy||explicitlyConfirmed!==true||!grant.canRequestReview||!this.live(grant))
      throw Error('intent_not_available');
    if((previousId!==null&&!uuid(previousId))||!['review','withdraw'].includes(action))throw Error('invalid_intent');
    const selection=normalize(raw),requestId=this.env.newId();
    if(!uuid(requestId))throw Error('invalid_request_key');
    return Object.freeze({grant:Object.freeze({...grant}),serial:++this.generation,
      body:Object.freeze({requestId,previousId,selection,action})});
  }
  // Optional S endpoint. The caller retains the prepared object on any
  // error and may retry explicitly with exactly the same request key.
  async issuePrepared(grant:PartsGrant,prepared:PreparedEvidenceIssue):Promise<EvidenceIntent>{
    if(this.pending||this.busy||!grant.canRequestReview||!this.live(grant)||
      !samePartsGrant(grant,prepared.grant)||prepared.serial!==this.generation)
      throw Error('obsolete_intent');
    this.busy=true;
    let raw:unknown;
    try{
      raw=await this.env.post(root(grant)+'/intent',{expectedRevision:grant.revision,...prepared.body});
    }finally{this.busy=false;}
    return this.bindIntent(grant,prepared,raw);
  }
  // The trusted parent sends prepared.body to its separately authorized
  // issuer. Bind only the exact reply from that request and live generation.
  bindIntent(grant:PartsGrant,prepared:PreparedEvidenceIssue,raw:unknown):EvidenceIntent{
    if(this.pending||this.busy||!grant.canRequestReview||!this.live(grant)||
      !samePartsGrant(grant,prepared.grant)||prepared.serial!==this.generation)
      throw Error('obsolete_intent');
    if(!exact(raw,['intentId','requestId'])||!uuid(raw.intentId)||!uuid(raw.requestId)||
      raw.requestId!==prepared.body.requestId)throw Error('invalid_intent_response');
    return Object.freeze({grant:Object.freeze({...grant}),intentId:raw.intentId,requestId:raw.requestId,
      previousId:prepared.body.previousId,selection:normalize(prepared.body.selection)});
  }
  // Intent must come from a separately authorized server workflow, and
  // explicit user confirmation is mandatory. This does not issue intents.
  async submit(grant:PartsGrant,intent:EvidenceIntent,explicitlyConfirmed:boolean){
    if(this.pending||this.busy||explicitlyConfirmed!==true||!grant.canRequestReview||
      !this.live(grant)||!samePartsGrant(grant,intent.grant))throw Error('evidence_not_available');
    if(!uuid(intent.intentId)||!uuid(intent.requestId)||(intent.previousId!==null&&!uuid(intent.previousId)))throw Error('invalid_intent');
    const selection=normalize(intent.selection),requestId=intent.requestId;
    this.pending=Object.freeze({grant:Object.freeze({...grant}),path:root(grant)+'/evidence',requestId,
      body:JSON.stringify({expectedRevision:grant.revision,requestId,previousId:intent.previousId,
        intentId:intent.intentId,selection})});
    return this.retry(grant);
  }
  // Deliberately never infer failure from an HTTP status: F may have
  // committed the event before its final authorization/disclosure fence.
  async retry(grant:PartsGrant):Promise<EvidenceReceipt>{
    const p=this.pending,g=Object.freeze({...grant});
    if(!p||this.busy||!g.canRequestReview||!sameScope(p.grant,g)||!this.live(g))throw Error('retry_not_available');
    this.busy=true;const serial=++this.generation;
    try{
      const raw=await this.env.post(p.path,JSON.parse(p.body));
      if(serial!==this.generation||!this.live(g)||this.pending!==p)throw Error('obsolete_receipt');
      const receipt=readReceipt(raw,p);
      this.pending=null;
      return receipt;
    }finally{this.busy=false;}
  }
}
