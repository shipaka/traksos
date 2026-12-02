export type PreferenceGrant={capability:'fleet_lease_reminder_owner';actorId:string;
  sessionEpoch:string;scopeEpoch:string;generation:number;canEdit:boolean};
export type PreferenceValue={revision:string|null;enabled:boolean;leadDays:number[]};
export type PreferenceDraft={enabled:boolean;leadDays:number[]};
export type PreferenceEdit={intent:string;expectedRevision:string|null;enabled:boolean;leadDays:number[]};
export type PreferenceTicket={grant:PreferenceGrant;serial:number};
export type PreferenceEditorView=
  | {status:'hidden'|'unavailable'|'loading'|'saving'|'refresh_required';notice?:'saved'|'conflict'|'unconfirmed'|'draft_lost'}
  | {status:'ready';value:PreferenceValue;draft:PreferenceDraft;canSave:boolean;canEdit:boolean};
const uuid=(v:unknown):v is string=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const token=(v:unknown):v is string=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(v);
const intent=(v:unknown):v is string=>typeof v==='string'&&/^[A-Za-z0-9_-]{32,256}$/.test(v);
const time=(n:number)=>Number.isSafeInteger(n)&&n>=0;
const record=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
const exact=(v:Record<string,unknown>,keys:string[])=>Object.keys(v).length===keys.length&&keys.every(k=>Object.prototype.hasOwnProperty.call(v,k));
function normalize(v:unknown,enabled:boolean):number[]|null{
  if(!Array.isArray(v)||v.length>12||!v.every(n=>Number.isInteger(n)&&n>=0&&n<=366)||
    new Set(v).size!==v.length||(enabled?v.length===0:v.length!==0))return null;
  return [...v].sort((a,b)=>a-b);
}
function decodeValue(v:unknown):PreferenceValue|null{
  if(!record(v)||!exact(v,['revision','enabled','leadDays'])||
    !(v.revision===null||uuid(v.revision))||typeof v.enabled!=='boolean')return null;
  const leadDays=normalize(v.leadDays,v.enabled);
  if(!leadDays||(v.revision===null&&v.enabled))return null;
  return {revision:v.revision,enabled:v.enabled,leadDays};
}
function validGrant(g:PreferenceGrant|null):g is PreferenceGrant{
  return !!g&&g.capability==='fleet_lease_reminder_owner'&&uuid(g.actorId)&&token(g.sessionEpoch)&&
    token(g.scopeEpoch)&&time(g.generation)&&typeof g.canEdit==='boolean';
}
function sameGrant(a:PreferenceGrant,b:PreferenceGrant){
  return a.capability===b.capability&&a.actorId===b.actorId&&a.sessionEpoch===b.sessionEpoch&&
    a.scopeEpoch===b.scopeEpoch&&a.generation===b.generation&&a.canEdit===b.canEdit;
}
const sameDraft=(a:PreferenceDraft,b:PreferenceDraft)=>a.enabled===b.enabled&&
  JSON.stringify(a.leadDays)===JSON.stringify(b.leadDays);
const copyDraft=(d:PreferenceDraft)=>({enabled:d.enabled,leadDays:[...d.leadDays]});
export const LEASE_PREFERENCE_FRESH_MS=30_000; // provisional UI bound, not intent lifetime
type Ready={value:PreferenceValue;draft:PreferenceDraft;intent:string;receivedAt:number};
/** Parent-owned memory coordinator. Parent must independently supply live grant,
 * monotonic clock, current foreground/network/session and invalidate on changes.
 * No storage, transport, auto-retry or implicit enablement.
 */
export class FleetLeaseReminderPreferenceEditor{
  private grant:PreferenceGrant|null=null;
  private serial=0;
  private status:PreferenceEditorView['status']='hidden';
  private ready:Ready|null=null;
  private pending:PreferenceEdit|null=null;
  private notice:'saved'|'conflict'|'unconfirmed'|undefined;
  invalidate(){
    ++this.serial;this.grant=null;this.ready=null;this.pending=null;this.status='hidden';this.notice=undefined;
  }
  private matches(g:PreferenceGrant|null,foreground:boolean){
    return foreground===true&&validGrant(g)&&!!this.grant&&sameGrant(this.grant,g);
  }
  private ticket(t:PreferenceTicket,g:PreferenceGrant|null,foreground:boolean){
    return this.matches(g,foreground)&&t.serial===this.serial&&sameGrant(t.grant,this.grant!);
  }
  lossNotice():'draft_lost'|'unconfirmed'|undefined{
    if(this.status==='saving'||this.notice==='unconfirmed')return 'unconfirmed';
    if(this.ready&&!sameDraft(this.ready.value,this.ready.draft))return 'draft_lost';
    return undefined;
  }
  private fresh(now:number){
    return !!this.ready&&time(now)&&now>=this.ready.receivedAt&&now-this.ready.receivedAt<LEASE_PREFERENCE_FRESH_MS;
  }
  view(g:PreferenceGrant|null,now:number,foreground:boolean):PreferenceEditorView{
    if(!this.matches(g,foreground))return {status:'hidden'};
    if(this.status!=='ready'||!this.ready)return {status:this.status as Exclude<PreferenceEditorView['status'],'ready'>,notice:this.notice};
    if(!this.fresh(now))return {status:'refresh_required',...(this.lossNotice()==='draft_lost'?{notice:'draft_lost' as const}:{})};
    const {value,draft}=this.ready;
    return {status:'ready',value:{...value,leadDays:[...value.leadDays]},draft:copyDraft(draft),
      canEdit:g!.canEdit,canSave:g!.canEdit&&normalize(draft.leadDays,draft.enabled)!==null&&!sameDraft(value,draft)};
  }
  beginRead(g:PreferenceGrant|null,foreground:boolean):PreferenceTicket|null{
    if(!validGrant(g)||!foreground){this.invalidate();return null;}
    if(this.matches(g,foreground)&&this.status==='saving')return null;
    this.invalidate();this.grant={...g};this.status='loading';
    return {grant:{...g},serial:this.serial};
  }
  acceptRead(t:PreferenceTicket,g:PreferenceGrant|null,foreground:boolean,payload:unknown,now:number):boolean{
    if(!this.ticket(t,g,foreground)||this.status!=='loading')return false;
    const value=record(payload)&&exact(payload,['value','intent'])?decodeValue(payload.value):null;
    if(!value||!record(payload)||!intent(payload.intent)||!time(now)){
      this.status='unavailable';return false;
    }
    this.ready={value,draft:copyDraft(value),intent:payload.intent,receivedAt:now};
    this.status='ready';return true;
  }
  failRead(t:PreferenceTicket,g:PreferenceGrant|null,foreground:boolean){
    if(this.ticket(t,g,foreground)&&this.status==='loading')this.status='unavailable';
  }
  edit(g:PreferenceGrant|null,now:number,foreground:boolean,draft:PreferenceDraft):boolean{
    if(!this.matches(g,foreground)||!g!.canEdit||this.status!=='ready'||!this.ready||!this.fresh(now)||
      !draft||typeof draft.enabled!=='boolean'||!Array.isArray(draft.leadDays))return false;
    // An enabled empty draft is allowed while editing but cannot be sent.
    const normalized=normalize(draft.leadDays,draft.enabled);
    if(!normalized&&!(draft.enabled&&draft.leadDays.length===0))return false;
    this.ready.draft={enabled:draft.enabled,leadDays:normalized??[]};return true;
  }
  beginSave(g:PreferenceGrant|null,now:number,foreground:boolean,confirmed:boolean):
    {ticket:PreferenceTicket;body:PreferenceEdit}|null{
    if(!confirmed||!this.matches(g,foreground)||!g!.canEdit||this.status!=='ready'||!this.ready||!this.fresh(now))return null;
    const {draft,value,intent}=this.ready,leadDays=normalize(draft.leadDays,draft.enabled);
    if(!leadDays||sameDraft(value,draft))return null;
    const body={intent,expectedRevision:value.revision,enabled:draft.enabled,leadDays};
    this.pending={...body,leadDays:[...body.leadDays]};this.ready=null;this.status='saving';++this.serial;
    return {ticket:{grant:{...g!},serial:this.serial},body:{...body,leadDays:[...body.leadDays]}};
  }
  finishSave(t:PreferenceTicket,g:PreferenceGrant|null,foreground:boolean,ack:unknown):boolean{
    if(!this.ticket(t,g,foreground)||this.status!=='saving'||!this.pending)return false;
    const p=this.pending;this.pending=null;this.status='refresh_required';this.notice='unconfirmed';
    const v=record(ack)&&exact(ack,['status','value'])?decodeValue(ack.value):null;
    if(!v||!record(ack))return false;
    if(ack.status==='conflict'&&v.revision!==p.expectedRevision){this.notice='conflict';return true;}
    if(ack.status==='saved'&&v.revision!==null&&v.revision!==p.expectedRevision&&sameDraft(v,p)){
      this.notice='saved';return true;
    }
    return false;
  }
}
