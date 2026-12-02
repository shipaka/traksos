import {MasterNextWorkWorkspaceGate} from './masterNextWorkWorkspaceGate.ts';
import {decodeConsent,validConsentGrant,type ConsentGrant} from './masterNextWorkConsentView.ts';
import type {MasterHintGrant} from './masterNextWorkHintView.ts';

export interface NextWorkRootDeps{
  /** Must inspect the current canonical authenticated context on every call. */
  live:(actorId:string,sessionMarker:string)=>boolean;
  readConsent:()=>Promise<unknown>;
  readHint:(body:Readonly<{completedOrderId:string}>)=>Promise<unknown>;
  wall:()=>number;mono:()=>number;
}
const uuid=(x:unknown)=>typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(x);
const clock=(x:number)=>Number.isFinite(x)&&x>=0;
function expiry(x:unknown):number|null{
  if(!x||typeof x!=='object'||Array.isArray(x))return null;
  const r=x as Record<string,unknown>;
  return Object.keys(r).length===2&&Object.hasOwn(r,'kind')&&Object.hasOwn(r,'expiresAtMs')&&
    r.kind==='existing_invite'&&typeof r.expiresAtMs==='number'&&Number.isSafeInteger(r.expiresAtMs)&&r.expiresAtMs>=0
    ?r.expiresAtMs:null;
}
/** Root-owned lifecycle bridge. Keep one instance across route and panel changes.
 * Bind only after the parent verifies live authentication; no token storage.
 * Discovery is an explicit action, not polling and not a server authorization
 * token. Every later hint request is still checked by the server. */
export class MasterNextWorkRoot{
  readonly workspace=new MasterNextWorkWorkspaceGate();
  private generation=0;
  private hintGeneration=0;
  private scope:ConsentGrant|null=null;
  constructor(private readonly d:NextWorkRootDeps,
    private readonly policy:{enabled:boolean;maxAgeMs:number;clockSkewBoundMs:number}){}
  invalidate(){this.scope=null;this.workspace.invalidate();}
  private live(g:ConsentGrant){
    try{return this.policy.enabled===true&&this.scope?.generation===g.generation&&
      this.workspace.consentAllowed(g)&&this.d.live(g.actorId,g.sessionMarker)===true;}catch{return false;}
  }
  bind(actorId:string,sessionMarker:string):ConsentGrant|null{
    this.invalidate();
    const g={actorId,sessionMarker,generation:++this.generation};
    try{
      if(this.policy.enabled!==true||!validConsentGrant(g)||this.d.live(actorId,sessionMarker)!==true||
        !this.workspace.bind(g))return null;
      this.scope=Object.freeze({...g});return {...g};
    }catch{return null;}
  }
  isConsentCurrent(g:ConsentGrant){return this.live(g);}
  isHintCurrent(h:MasterHintGrant){
    return !!this.scope&&this.live(this.scope)&&this.workspace.hintAllowed(h);
  }
  /** One explicit discovery through the existing authenticated endpoints.
   * Positive response establishes a bounded LOCAL hint grant for the same
   * completed order. T18 host uses this verified result directly within its
   * lease; earlier standalone T11 panel can perform another explicit read. */
  async discover(completedOrderId:string,isCompletionCurrent:()=>boolean=()=>true):Promise<MasterHintGrant|null>{
    const g=this.scope;
    const valid=()=>{try{return isCompletionCurrent()===true;}catch{return false;}};
    if(!g||!uuid(completedOrderId)||!this.live(g)||!valid())return null;
    this.workspace.revokeHint();
    const p={...this.policy};
    if(!Number.isSafeInteger(p.maxAgeMs)||p.maxAgeMs<1||p.maxAgeMs>60000||
      !Number.isSafeInteger(p.clockSkewBoundMs)||p.clockSkewBoundMs<0||p.clockSkewBoundMs>60000)return null;
    const w0=this.d.wall(),m0=this.d.mono();
    if(!clock(w0)||!clock(m0))return null;
    return this.workspace.discoverHint(g,()=>this.live(g)&&valid(),async still=>{
      const c=decodeConsent(await this.d.readConsent());
      if(!c?.effective||!still())return null;
      return this.d.readHint(Object.freeze({completedOrderId}));
    },result=>{
      const end=expiry(result),w=this.d.wall(),m=this.d.mono();
      if(end===null||!clock(w)||!clock(m)||w<w0||m<m0)return null;
      const duration=Math.floor(Math.min(end-p.clockSkewBoundMs-w,p.maxAgeMs-(m-m0),p.maxAgeMs-(w-w0)));
      if(duration<=0||!Number.isSafeInteger(duration))return null;
      const grant={enabled:true,masterId:g.actorId,completedOrderId,sessionMarker:g.sessionMarker,generation:++this.hintGeneration};
      const lease=()=>{
        const a=this.d.wall(),b=this.d.mono();
        return this.live(g)&&valid()&&this.policy.maxAgeMs===p.maxAgeMs&&this.policy.clockSkewBoundMs===p.clockSkewBoundMs&&
          clock(a)&&clock(b)&&a>=w&&b>=m&&a<w+duration&&b<m+duration;
      };
      return {grant,lease};
    });
  }
  /** Attach once at the authenticated root, not just when a panel is visible. */
  attach(win:EventTarget,doc:EventTarget,foreground:()=>boolean):()=>void{
    const invalidate=()=>this.invalidate();
    const visibility=()=>{if(!foreground())invalidate();};
    const network=(e:Event)=>{if((e as CustomEvent<{online?:boolean}>).detail?.online===false)invalidate();};
    const events=['pagehide','offline','traksos-auth-session-change','traksos-auth-external-change','traksos-auth-expired'];
    events.forEach(n=>win.addEventListener(n,invalidate));
    doc.addEventListener('visibilitychange',visibility);win.addEventListener('traksos-connection',network);
    return ()=>{invalidate();events.forEach(n=>win.removeEventListener(n,invalidate));
      doc.removeEventListener('visibilitychange',visibility);win.removeEventListener('traksos-connection',network);};
  }
}
