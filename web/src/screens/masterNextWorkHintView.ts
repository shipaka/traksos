/** P12-10 candidate: memory-only read coordinator, not mounted in the cabinet.
 * Parent must bind capability to canonical account, session and completion,
 * increment generation on every invalidation (including same-token ABA).
 */
export interface MasterHintGrant {
  readonly enabled:boolean;
  readonly masterId:string;
  readonly completedOrderId:string;
  readonly generation:number;
  /** Opaque parent-local session marker, not a bearer or server session hash. */
  readonly sessionMarker:string;
}
export interface MasterHintViewDeps {
  grant:()=>MasterHintGrant|null;
  foreground:()=>boolean;
  online:()=>boolean;
  wallNow:()=>number;
  monotonicNow:()=>number;
  /** Parent must use the existing authenticated transport, no automatic retry. */
  read:(body:Readonly<{completedOrderId:string}>)=>Promise<unknown>;
}
export interface MasterHintViewPolicy {
  enabled:boolean;
  /** Independently established upper bound on server/client wall-clock skew. */
  clockSkewBoundMs:number;
  maxVisibleMs:number;
}
export type MasterHintViewState='hidden'|'loading'|'existing_invite';
const uuid=(x:unknown):x is string=>typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(x);
const safe=(x:unknown):x is number=>typeof x==='number'&&Number.isSafeInteger(x)&&x>=0;
const mono=(x:unknown):x is number=>typeof x==='number'&&Number.isFinite(x)&&x>=0;
function valid(g:MasterHintGrant|null):g is MasterHintGrant{
  return !!g&&g.enabled===true&&uuid(g.masterId)&&uuid(g.completedOrderId)&&safe(g.generation)&&
    typeof g.sessionMarker==='string'&&g.sessionMarker.length>0&&g.sessionMarker.length<=128;
}
function same(a:MasterHintGrant,b:MasterHintGrant):boolean{
  return a.masterId===b.masterId&&a.completedOrderId===b.completedOrderId&&
    a.generation===b.generation&&a.sessionMarker===b.sessionMarker;
}
function expiry(x:unknown):number|null{
  if(!x||typeof x!=='object'||Array.isArray(x))return null;
  const r=x as Record<string,unknown>;
  return Object.keys(r).length===2&&Object.prototype.hasOwnProperty.call(r,'kind')&&
    Object.prototype.hasOwnProperty.call(r,'expiresAtMs')&&r.kind==='existing_invite'&&safe(r.expiresAtMs)
    ?r.expiresAtMs:null;
}
export class MasterNextWorkHintView {
  private epoch=0;
  private pending:{grant:MasterHintGrant;epoch:number}|null=null;
  private visible:{grant:MasterHintGrant;epoch:number;wallStart:number;monoStart:number;wallEnd:number;monoEnd:number;skew:number;maxVisible:number}|null=null;
  constructor(private readonly d:MasterHintViewDeps,private readonly policy:MasterHintViewPolicy){}
  /** Call on logout, foreground loss, connection loss, role/presence/order
   * change and unmount. An old request still occupies the single-flight slot. */
  invalidate():void{this.epoch++;this.visible=null;}
  private current():MasterHintGrant|null{
    const p=this.policy;
    if(p.enabled!==true||!safe(p.clockSkewBoundMs)||p.clockSkewBoundMs>60000||
      !safe(p.maxVisibleMs)||p.maxVisibleMs<1||p.maxVisibleMs>60000||
      this.d.foreground()!==true||this.d.online()!==true)return null;
    const g=this.d.grant();return valid(g)?{...g}:null;
  }
  state():MasterHintViewState{
    try{
      const g=this.current();
      if(!g){this.invalidate();return 'hidden';}
      const v=this.visible;
      if(v){
        const w=this.d.wallNow(),m=this.d.monotonicNow();
        if(v.epoch===this.epoch&&same(v.grant,g)&&v.skew===this.policy.clockSkewBoundMs&&
          v.maxVisible===this.policy.maxVisibleMs&&safe(w)&&mono(m)&&
          w>=v.wallStart&&m>=v.monoStart&&w<v.wallEnd&&m<v.monoEnd)return 'existing_invite';
        this.invalidate();
      }
      const p=this.pending;
      if(p&&p.epoch===this.epoch&&same(p.grant,g))return 'loading';
      if(p&&p.epoch===this.epoch)this.invalidate();
      return 'hidden';
    }catch{this.invalidate();return 'hidden';}
  }
  /** Explicit user/parent action only, never automatic polling or retry. */
  async load():Promise<MasterHintViewState>{
    if(this.pending)return this.state();
    this.invalidate();
    try{
      const g=this.current();if(!g)return 'hidden';
      const w0=this.d.wallNow(),m0=this.d.monotonicNow();
      if(!safe(w0)||!mono(m0))return 'hidden';
      const p={grant:g,epoch:this.epoch};this.pending=p;
      const skew=this.policy.clockSkewBoundMs,maxVisible=this.policy.maxVisibleMs;
      try{
        const result=await this.d.read(Object.freeze({completedOrderId:g.completedOrderId}));
        const current=this.current(),w=this.d.wallNow(),m=this.d.monotonicNow();
        const end=expiry(result);
        if(p.epoch!==this.epoch||!current||!same(g,current)||!safe(w)||!mono(m)||
          w<w0||m<m0||end===null||this.policy.clockSkewBoundMs!==skew||
          this.policy.maxVisibleMs!==maxVisible)return 'hidden';
        const remaining=Math.floor(Math.min(end-skew-w,maxVisible-(m-m0),maxVisible-(w-w0)));
        if(!safe(remaining)||remaining<=0||!safe(w+remaining)||!mono(m+remaining))return 'hidden';
        this.visible={grant:g,epoch:p.epoch,wallStart:w,monoStart:m,wallEnd:w+remaining,monoEnd:m+remaining,skew,maxVisible};
        return this.state();
      }catch{this.visible=null;return 'hidden';}
      finally{if(this.pending===p)this.pending=null;}
    }catch{this.invalidate();return 'hidden';}
  }
}
