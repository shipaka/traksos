import {FleetLeaseReminderPreferenceEditor,type PreferenceGrant,type PreferenceDraft,
  type PreferenceEdit,type PreferenceEditorView} from './fleetLeaseReminderPreferenceEditor.ts';

export type LeasePreferenceClientContext={grant:PreferenceGrant|null;foreground:boolean;online:boolean;transportEpoch:number};
export interface LeasePreferenceClientDependencies{
  context():LeasePreferenceClientContext;
  now():number;
  read(grant:PreferenceGrant):Promise<unknown>;
  save(command:PreferenceEdit,grant:PreferenceGrant):Promise<unknown>;
}
function contextKey(c:LeasePreferenceClientContext|null):string|null{
  const g=c?.grant;
  if(!c||!g||c.foreground!==true||c.online!==true||!Number.isSafeInteger(c.transportEpoch)||
    c.transportEpoch<0||g.capability!=='fleet_lease_reminder_owner'||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(g.actorId)||
    !/^[A-Za-z0-9_-]{1,128}$/.test(g.sessionEpoch)||!/^[A-Za-z0-9_-]{1,128}$/.test(g.scopeEpoch)||
    !Number.isSafeInteger(g.generation)||g.generation<0||typeof g.canEdit!=='boolean')return null;
  return JSON.stringify([c.transportEpoch,g.actorId,g.sessionEpoch,g.scopeEpoch,g.generation,g.canEdit]);
}
/** Root-owned; keep this instance across panel remounts. The parent supplies
 * independently verified grant and non-reused session/scope generations.
 * An invalidation never releases an outstanding transport or replays a POST. */
export class FleetLeasePreferenceClient{
  private readonly editor=new FleetLeaseReminderPreferenceEditor();
  private key:string|null=null;
  private busy=false;
  private grantKey:string|null=null;
  private warning:{grantKey:string;notice:'draft_lost'|'unconfirmed'}|null=null;
  private actionVersion=0;
  private scopeVersion=0;
  private disposed=false;
  private readonly listeners=new Set<()=>void>();
  constructor(private readonly d:LeasePreferenceClientDependencies){}
  subscribe(fn:()=>void):()=>void{
    if(this.disposed)return ()=>{};
    this.listeners.add(fn);return ()=>{this.listeners.delete(fn);};
  }
  private emit(){for(const fn of [...this.listeners]){try{fn();}catch{/* presentation only */}}}
  private reset(){this.key=null;this.grantKey=null;++this.actionVersion;++this.scopeVersion;this.editor.invalidate();this.emit();}
  invalidate(){this.warning=null;this.reset();}
  /** Only for transport/visibility transitions, never authentication or authority changes. */
  suspend(){
    const notice=this.editor.lossNotice();
    if(notice&&this.grantKey)this.warning={grantKey:this.grantKey,notice};
    this.reset();
  }
  dispose(){this.disposed=true;this.invalidate();this.listeners.clear();}
  /** Parent must call invalidate on every grant/session/lifecycle transition,
   * even when a value later returns to its former state. */
  private sync(){
    let c:LeasePreferenceClientContext|null=null,n=-1;
    if(!this.disposed){try{
      const current=this.d.context();c={...current,grant:current.grant?{...current.grant}:null};
      n=this.d.now();
    }catch{c=null;}}
    const key=Number.isSafeInteger(n)&&n>=0?contextKey(c):null;
    if(key!==this.key){
      // An unexpected context change is not an explicit lifecycle suspension.
      if(this.key!==null)this.warning=null;
      this.key=key;++this.actionVersion;++this.scopeVersion;this.editor.invalidate();
    }
    this.grantKey=key&&c?.grant?JSON.stringify([c.grant.actorId,c.grant.sessionEpoch,c.grant.scopeEpoch,c.grant.generation,c.grant.canEdit]):null;
    if(this.grantKey&&this.warning&&this.warning.grantKey!==this.grantKey)this.warning=null;
    return key&&c?.grant?{grant:c.grant,now:n,key}:null;
  }
  view():PreferenceEditorView{
    const s=this.sync();if(!s)return {status:'hidden'};
    const v=this.editor.view(s.grant,s.now,true);
    if(this.warning&&!this.busy&&(v.status==='hidden'||v.status==='unavailable'||v.status==='refresh_required'))
      return {status:'refresh_required',notice:this.warning.notice};
    return v.status==='hidden'?{status:this.busy?'loading':'unavailable'}:v;
  }
  /** Capture the exact rendered action generation, not a mutable draft or
   * private identifier. The host must additionally fence its own unmount.
   * Recheck the live view (including expiry) at each explicit user action. */
  bindPanel(){
    const view=this.view(),version=this.actionVersion,scope=this.scopeVersion;
    const current=()=>{
      const latest=this.view();
      return this.actionVersion===version&&this.scopeVersion===scope&&latest.status===view.status?latest:null;
    };
    return {view,scopeVersion:scope,
      reload:async()=>{
        const latest=current();
        return latest&&(latest.status==='unavailable'||latest.status==='refresh_required')?this.reload():false;
      },
      edit:(draft:PreferenceDraft)=>{
        const latest=current();
        return latest?.status==='ready'&&latest.canEdit?this.edit(draft):false;
      },
      save:async()=>{
        const latest=current();
        return latest?.status==='ready'&&latest.canSave?this.save(true):false;
      }
    };
  }
  refreshView(){this.sync();this.emit();}
  hasPendingOperation(){return this.busy;}
  /** Memory-only generic warning; never exposes a draft, intent or result. */
  pendingLossNotice(){return this.editor.lossNotice()??this.warning?.notice;}
  /** Root calls only after independent same-scope revalidation. */
  restoreLossNotice(grant:PreferenceGrant,notice:'draft_lost'|'unconfirmed'):boolean{
    const s=this.sync();
    if(!s||this.busy||!this.grantKey||
      s.grant.actorId!==grant.actorId||s.grant.sessionEpoch!==grant.sessionEpoch||
      s.grant.scopeEpoch!==grant.scopeEpoch||s.grant.generation!==grant.generation||
      s.grant.canEdit!==grant.canEdit||grant.capability!=='fleet_lease_reminder_owner'||
      (notice!=='draft_lost'&&notice!=='unconfirmed'))return false;
    this.warning={grantKey:this.grantKey,notice};this.emit();return true;
  }
  edit(draft:PreferenceDraft):boolean{
    const s=this.sync();if(!s||this.busy)return false;
    const ok=this.editor.edit(s.grant,s.now,true,draft);if(ok){++this.actionVersion;this.emit();}return ok;
  }
  async reload():Promise<boolean>{
    const s=this.sync();if(!s||this.busy)return false;
    const lost=this.editor.lossNotice();
    if(lost&&this.grantKey)this.warning={grantKey:this.grantKey,notice:lost};
    const ticket=this.editor.beginRead(s.grant,true);if(!ticket)return false;
    this.busy=true;++this.actionVersion;
    try{
      // Dispatch before notifying presentation listeners, which may change scope.
      const result=this.d.read({...s.grant});this.emit();
      const payload=await result,latest=this.sync();
      const accepted=!!latest&&latest.key===s.key&&this.editor.acceptRead(ticket,latest.grant,true,payload,latest.now);
      if(accepted)this.warning=null;
      return accepted;
    }catch{
      const latest=this.sync();
      if(latest&&latest.key===s.key)this.editor.failRead(ticket,latest.grant,true);
      return false;
    }finally{this.busy=false;++this.actionVersion;this.emit();}
  }
  async save(confirmed:boolean):Promise<boolean>{
    const s=this.sync();if(!s||this.busy)return false;
    const attempt=this.editor.beginSave(s.grant,s.now,true,confirmed===true);if(!attempt)return false;
    this.busy=true;++this.actionVersion;
    try{
      const result=this.d.save(attempt.body,{...s.grant});this.emit();
      const ack=await result,latest=this.sync();
      return !!latest&&latest.key===s.key&&this.editor.finishSave(attempt.ticket,latest.grant,true,ack);
    }catch{
      const latest=this.sync();
      if(latest&&latest.key===s.key)this.editor.finishSave(attempt.ticket,latest.grant,true,null);
      return false;
    }finally{this.busy=false;++this.actionVersion;this.emit();}
  }
}
