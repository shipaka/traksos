/** T14 DTOs and memory-only coordinator. No bearer, storage or auto-retry. */
export interface ConsentSnapshot{
  kind:'current';enabled:boolean;effective:boolean;revision:number;
  termsVersion:string;acceptedTermsVersion:string|null;canEnable:boolean;
}
export interface ConsentIntent{enabled:boolean;expectedRevision:number;termsVersion:string}
export interface ConsentGrant{actorId:string;sessionMarker:string;generation:number}
export type ConsentViewState=
  |{kind:'idle'|'loading'|'saving'|'unknown'|'conflict'}
  |{kind:'current';snapshot:ConsentSnapshot};
const version=(x:unknown):x is string=>typeof x==='string'&&/^[a-zA-Z0-9._-]{1,64}$/.test(x);
const revision=(x:unknown):x is number=>typeof x==='number'&&Number.isSafeInteger(x)&&x>=0;
const uuid=(x:unknown):x is string=>typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(x);
function exact(x:unknown,keys:string[]):x is Record<string,unknown>{
  return !!x&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).length===keys.length&&keys.every(k=>Object.hasOwn(x,k));
}
export function decodeConsent(x:unknown):ConsentSnapshot|null{
  if(!exact(x,['kind','enabled','effective','revision','termsVersion','acceptedTermsVersion','canEnable'])||
    x.kind!=='current'||typeof x.enabled!=='boolean'||typeof x.effective!=='boolean'||
    typeof x.canEnable!=='boolean'||!revision(x.revision)||!version(x.termsVersion)||
    (x.revision===0?(x.enabled||x.acceptedTermsVersion!==null):!version(x.acceptedTermsVersion))||
    x.effective!==(x.enabled&&x.canEnable&&x.acceptedTermsVersion===x.termsVersion))return null;
  return {kind:'current',enabled:x.enabled,effective:x.effective,revision:x.revision,termsVersion:x.termsVersion,
    acceptedTermsVersion:x.acceptedTermsVersion as string|null,canEnable:x.canEnable};
}
export function validConsentGrant(g:ConsentGrant|null):g is ConsentGrant{
  return !!g&&uuid(g.actorId)&&revision(g.generation)&&typeof g.sessionMarker==='string'&&
    g.sessionMarker.length>0&&g.sessionMarker.length<=128;
}
function same(a:ConsentGrant,b:ConsentGrant){return a.actorId===b.actorId&&a.sessionMarker===b.sessionMarker&&a.generation===b.generation;}
function validClock(n:number){return Number.isFinite(n)&&n>=0;}
export interface ConsentViewDeps{
  grant:()=>ConsentGrant|null;
  now:()=>number;
  read:()=>Promise<unknown>;
  write:(intent:Readonly<ConsentIntent>)=>Promise<unknown>;
  /** Must synchronously revoke local hint capability before any write. */
  invalidateHint:()=>void;
}
export class MasterNextWorkConsentView{
  private epoch=0;
  private active=false;
  private stateValue:ConsentViewState={kind:'idle'};
  private bound:ConsentGrant|null=null;
  private readAt=NaN;
  constructor(private readonly d:ConsentViewDeps,private readonly maxAgeMs:number){}
  invalidate(){this.epoch++;this.stateValue={kind:'idle'};this.bound=null;this.readAt=NaN;}
  private current():ConsentGrant|null{
    const g=this.d.grant();
    return validConsentGrant(g)&&Number.isSafeInteger(this.maxAgeMs)&&this.maxAgeMs>0&&this.maxAgeMs<=60000?{...g}:null;
  }
  state():ConsentViewState{
    try{
      const g=this.current(),n=this.d.now();
      if(!g||!validClock(n)||this.bound&&!same(g,this.bound)){
        this.invalidate();return {kind:'idle'};
      }
      if(this.stateValue.kind==='current'&&(n<this.readAt||n-this.readAt>=this.maxAgeMs)){
        this.invalidate();return {kind:'idle'};
      }
      return this.stateValue.kind==='current'?{kind:'current',snapshot:{...this.stateValue.snapshot}}:{...this.stateValue};
    }catch{this.invalidate();return {kind:'idle'};}
  }
  private still(g:ConsentGrant,e:number,start:number):boolean{
    const current=this.current(),n=this.d.now();
    return this.epoch===e&&!!current&&same(g,current)&&validClock(n)&&n>=start&&n-start<this.maxAgeMs;
  }
  async load():Promise<ConsentViewState>{
    if(this.active)return this.state();
    this.invalidate();
    const e=this.epoch;
    try{
      const g=this.current(),start=this.d.now();if(!g||!validClock(start))return this.state();
      this.active=true;this.bound=g;this.stateValue={kind:'loading'};
      try{
        const r=decodeConsent(await this.d.read());
        if(!this.still(g,e,start)){this.invalidate();return this.state();}
        this.readAt=start;
        this.stateValue=r?{kind:'current',snapshot:r}:{kind:'unknown'};
      }catch{if(this.epoch===e)this.stateValue={kind:'unknown'};}
      finally{this.active=false;}
      return this.state();
    }catch{this.invalidate();return this.state();}
  }
  /** Confirmation binds to the displayed snapshot; caller must show approved text.
   * Any write invalidates the displayed snapshot and local hint capability.
   * Even saved is not a fresh current-state read, so require manual readback. */
  async change(intent:ConsentIntent,confirmed:boolean):Promise<ConsentViewState>{
    if(this.active||confirmed!==true)return this.state();
    const state=this.state();
    if(state.kind!=='current')return state;
    const s=state.snapshot;
    if(typeof intent.enabled!=='boolean'||intent.expectedRevision!==s.revision||
      intent.termsVersion!==s.termsVersion||s.revision>=Number.MAX_SAFE_INTEGER||
      (intent.enabled?(!s.canEnable||s.effective):!s.enabled))return state;
    try{
      const g=this.current(),start=this.d.now();if(!g||!validClock(start))return this.state();
      const body=Object.freeze({enabled:intent.enabled,expectedRevision:s.revision,termsVersion:s.termsVersion});
      this.invalidate();const e=this.epoch;
      this.active=true;this.bound=g;this.stateValue={kind:'saving'};
      try{
        this.d.invalidateHint();
        if(!this.still(g,e,start)){this.invalidate();return this.state();}
        const r=await this.d.write(body);
        if(!this.still(g,e,start)){this.invalidate();return this.state();}
        // A saved response is a historical receipt, not a fresh setting.
        // Leave the state idle and require an explicit GET to show current.
        if(exact(r,['kind','enabled','revision','termsVersion'])&&r.kind==='saved'&&
          r.enabled===body.enabled&&r.revision===body.expectedRevision+1&&r.termsVersion===body.termsVersion)
          this.stateValue={kind:'idle'};
        else if(exact(r,['kind'])&&r.kind==='conflict')this.stateValue={kind:'conflict'};
        else this.stateValue={kind:'unknown'};
      }catch{if(this.epoch===e)this.stateValue={kind:'unknown'};}
      finally{this.active=false;}
      return this.state();
    }catch{this.invalidate();return this.state();}
  }
}
