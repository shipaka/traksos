import {MasterNextWorkRoot} from './masterNextWorkRoot.ts';
import {MasterNextWorkCompletionSource} from './masterNextWorkCompletionSource.ts';
import {MasterNextWorkDiscovery,sameSelection,type SelectedCompletion} from './masterNextWorkDiscovery.ts';
import type {ConsentGrant} from './masterNextWorkConsentView.ts';

export interface ParentMasterScope{
  actorId:string;generation:number;mode:string;production:boolean;enabled:boolean;
}
export interface CabinetRootDeps{
  scope:()=>ParentMasterScope|null;token:()=>string|null;
  foreground:()=>boolean;online:()=>boolean;outsideSandbox:()=>boolean;
  selectedOrder:()=>string|null;
  readMe:()=>Promise<unknown>;readOrder:(id:string)=>Promise<unknown>;
  readConsent:()=>Promise<unknown>;readHint:(b:Readonly<{completedOrderId:string}>)=>Promise<unknown>;
  wall:()=>number;mono:()=>number;
}
export interface CabinetRootPolicy{
  enabled:boolean;maxAgeMs:number;clockSkewBoundMs:number;completionMaxAgeMs:number;
}
export interface CabinetRootView{
  grant:ConsentGrant|null;selection:SelectedCompletion|null;busy:boolean;
}
const uuid=(x:unknown):x is string=>typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(x);
const record=(x:unknown):Record<string,unknown>|null=>x!==null&&typeof x==='object'&&!Array.isArray(x)?x as Record<string,unknown>:null;
function validScope(s:ParentMasterScope|null):s is ParentMasterScope{
  return !!s&&uuid(s.actorId)&&Number.isSafeInteger(s.generation)&&s.generation>=0&&s.mode==='performer'&&
    s.production===true&&s.enabled===true;
}
function sameScope(a:ParentMasterScope,b:ParentMasterScope|null){
  return validScope(b)&&a.actorId===b.actorId&&a.generation===b.generation;
}
function confirmedMaster(x:unknown,id:string){
  const r=record(x),p=record(r?.performer);
  return !!r&&r.id===id&&Array.isArray(r.roles)&&r.roles.includes('master')&&
    !r.roles.some(role=>role==='admin'||role==='moderator')&&p?.kind==='master';
}
/** Strict hash route; do not infer a selection from a list or arbitrary route. */
export function selectedOrderFromHash(hash:string):string|null{
  const path=hash.split('?')[0];const match=/^#\/order\/([^/]+)$/.exec(path);
  return match&&uuid(match[1])?match[1]:null;
}
/** Root-owned lifecycle, not authority to accept orders. The parent must
 * increment generation on every authentication/role transition, including ABA. */
export class MasterNextWorkCabinetRoot{
  readonly root:MasterNextWorkRoot;
  readonly discovery:MasterNextWorkDiscovery;
  private epoch=0;
  private selectionGeneration=0;
  private scope:{parent:ParentMasterScope;token:string;marker:string}|null=null;
  private grant:ConsentGrant|null=null;
  private selection:SelectedCompletion|null=null;
  private busy=false;
  private listeners=new Set<()=>void>();
  constructor(private readonly d:CabinetRootDeps,private readonly policy:CabinetRootPolicy){
    this.root=new MasterNextWorkRoot({
      live:(actor,marker)=>this.liveScope(actor,marker),readConsent:d.readConsent,readHint:d.readHint,
      wall:d.wall,mono:d.mono
    },policy);
    this.discovery=new MasterNextWorkDiscovery(this.root,new MasterNextWorkCompletionSource({
      live:(g,id)=>this.root.isConsentCurrent(g)&&!!this.selection&&this.selection.orderId===id&&this.isSelected(this.selection),
      readOrder:d.readOrder,wall:d.wall,mono:d.mono
    },policy.completionMaxAgeMs));
  }
  subscribe(fn:()=>void):()=>void{this.listeners.add(fn);return ()=>{this.listeners.delete(fn);};}
  private notify(){for(const fn of [...this.listeners]){try{fn();}catch{/* isolate listener */}}}
  private eligible(){
    try{return this.policy.enabled===true&&this.d.foreground()===true&&this.d.online()===true&&
      this.d.outsideSandbox()===true&&validScope(this.d.scope())&&!!this.d.token();}catch{return false;}
  }
  private matches(parent:ParentMasterScope,token:string){
    try{return this.eligible()&&this.d.token()===token&&sameScope(parent,this.d.scope());}catch{return false;}
  }
  private liveScope(actor:string,marker:string){
    const s=this.scope;
    return !!s&&s.parent.actorId===actor&&s.marker===marker&&this.matches(s.parent,s.token);
  }
  /** Use on logout/offline/visibility/role changes, before any new bind. */
  invalidate(){
    this.epoch++;this.scope=null;this.grant=null;this.selection=null;this.selectionGeneration++;
    this.discovery.invalidate();this.root.invalidate();this.notify();
    // Never clear busy until the physical identity request settles.
  }
  clearSelection(){
    this.selectionGeneration++;this.selection=null;this.discovery.invalidate();this.notify();
  }
  reconcile(){
    if(this.scope&&!this.liveScope(this.scope.parent.actorId,this.scope.marker)){this.invalidate();return;}
    if(this.selection&&!this.isSelected(this.selection))this.clearSelection();
  }
  view():CabinetRootView{
    const g=this.grant;
    const valid=!!g&&this.root.isConsentCurrent(g);
    return {grant:valid?{...g}:null,selection:valid&&this.selection&&this.isSelected(this.selection)?{...this.selection}:null,busy:this.busy};
  }
  canActivate():boolean{return !this.busy&&this.eligible();}
  isSelected(s:SelectedCompletion):boolean{
    try{return !!this.grant&&this.root.isConsentCurrent(this.grant)&&sameSelection(s,this.selection)&&
      this.d.selectedOrder()===s.orderId;}catch{return false;}
  }
  canSelectCurrent():boolean{
    try{return !!this.grant&&this.root.isConsentCurrent(this.grant)&&uuid(this.d.selectedOrder());}catch{return false;}
  }
  /** Explicit re-selection on the currently displayed order, no network. */
  selectCurrent():SelectedCompletion|null{
    this.clearSelection();
    const g=this.grant;
    if(!g||!this.root.isConsentCurrent(g))return null;
    try{
      const orderId=this.d.selectedOrder();
      if(!uuid(orderId)||!Number.isSafeInteger(this.selectionGeneration))return null;
      this.selection=Object.freeze({orderId,generation:this.selectionGeneration});this.notify();return {...this.selection};
    }catch{return null;}
  }
  /** Fresh canonical identity read: offline identity cannot bind a grant. */
  async activate():Promise<boolean>{
    if(!this.canActivate())return false;
    this.busy=true;
    try{
      this.invalidate();
      const epoch=this.epoch,selectionEpoch=this.selectionGeneration,selectedOrder=this.d.selectedOrder();
      const current=this.d.scope(),token=this.d.token();
      if(!validScope(current)||!token||!Number.isSafeInteger(epoch))return false;
      const parent=Object.freeze({...current});
      const raw=await this.d.readMe();
      if(epoch!==this.epoch||!this.matches(parent,token)||!confirmedMaster(raw,parent.actorId))return false;
      const marker='next-work-'+epoch;
      this.scope={parent,token,marker};
      const g=this.root.bind(parent.actorId,marker);
      if(!g||!this.liveScope(parent.actorId,marker)){this.invalidate();return false;}
      this.grant=Object.freeze({...g});
      if(selectionEpoch===this.selectionGeneration&&selectedOrder===this.d.selectedOrder())this.selectCurrent();else this.notify();
      return true;
    }catch{this.invalidate();return false;}
    finally{this.busy=false;this.notify();}
  }
  /** Existing realtime events invalidate; they never trigger network reads.
   * If order/payment event lacks an ID, retire current selection conservatively. */
  onServerEvent(raw:unknown){
    const e=record(raw);
    if(!e)return;
    if(e.type==='order'||e.type==='payment'){
      if(this.selection&&(!uuid(e.orderId)||e.orderId===this.selection.orderId))this.clearSelection();
    }else if(e.type==='line_status'){this.invalidate();}
  }
  attach(win:EventTarget,doc:EventTarget,subscribeEvents:(fn:(e:unknown)=>void)=>()=>void):()=>void{
    const lost=()=>this.invalidate(),route=()=>this.clearSelection();
    const visibility=()=>{if(!this.d.foreground())lost();};
    const network=(e:Event)=>{if((e as CustomEvent<{online?:boolean}>).detail?.online===false)lost();};
    const names=['pagehide','offline','traksos-auth-session-change','traksos-auth-external-change','traksos-auth-expired'];
    names.forEach(n=>win.addEventListener(n,lost));win.addEventListener('hashchange',route);
    doc.addEventListener('visibilitychange',visibility);win.addEventListener('traksos-connection',network);
    const stop=subscribeEvents(e=>this.onServerEvent(e));
    return ()=>{lost();stop();names.forEach(n=>win.removeEventListener(n,lost));win.removeEventListener('hashchange',route);
      doc.removeEventListener('visibilitychange',visibility);win.removeEventListener('traksos-connection',network);};
  }
}
