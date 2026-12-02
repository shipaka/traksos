import {MasterNextWorkCompletionSource} from './masterNextWorkCompletionSource.ts';
import {MasterNextWorkRoot} from './masterNextWorkRoot.ts';
import {validConsentGrant,type ConsentGrant} from './masterNextWorkConsentView.ts';
import type {MasterHintGrant} from './masterNextWorkHintView.ts';
import type {CurrentCompletion} from './masterNextWorkCabinetGate.ts';

export interface SelectedCompletion{orderId:string;generation:number}
const uuid=(x:unknown)=>typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(x);
export function validSelection(x:SelectedCompletion|null):x is SelectedCompletion{
  return !!x&&uuid(x.orderId)&&Number.isSafeInteger(x.generation)&&x.generation>=0;
}
export function sameSelection(a:SelectedCompletion|null,b:SelectedCompletion|null):boolean{
  return validSelection(a)&&validSelection(b)&&a.orderId===b.orderId&&a.generation===b.generation;
}
const sameHint=(a:MasterHintGrant,b:MasterHintGrant)=>a.enabled===true&&b.enabled===true&&
  a.masterId===b.masterId&&a.sessionMarker===b.sessionMarker&&a.completedOrderId===b.completedOrderId&&a.generation===b.generation;
const check=(f:()=>boolean)=>{try{return f()===true;}catch{return false;}};

/** Retain one per authenticated root. Do not mix with independent legacy
 * hint discovery. A selected order is an intent, not proof of completion. */
export class MasterNextWorkDiscovery{
  private epoch=0;
  private flight=false;
  private active:{hint:MasterHintGrant;live:()=>boolean}|null=null;
  constructor(readonly root:MasterNextWorkRoot,private readonly source:MasterNextWorkCompletionSource){}
  invalidate(){
    this.epoch++;this.active=null;this.source.invalidate();this.root.workspace.revokeHint();
    // A cancelled request still owns the single flight until it settles.
  }
  isCurrent(h:MasterHintGrant):boolean{
    const a=this.active;
    if(!a||!sameHint(a.hint,h))return false;
    if(!check(a.live)||!this.root.isHintCurrent(h)){this.invalidate();return false;}
    return true;
  }
  async discover(g:ConsentGrant,s:SelectedCompletion,live:()=>boolean):Promise<MasterHintGrant|null>{
    if(this.flight||!validConsentGrant(g)||!validSelection(s)||!check(live)||!this.root.isConsentCurrent(g))return null;
    this.invalidate();
    const epoch=this.epoch,grant=Object.freeze({...g}),selection=Object.freeze({...s});
    const still=()=>this.epoch===epoch&&check(live)&&this.root.isConsentCurrent(grant);
    // Consent withdrawal/revision or another hint revocation during the
    // initial detail read must cancel this attempt before further requests.
    const fence=this.root.workspace.captureHintFence();
    this.flight=true;
    try{
      let observed:CurrentCompletion|null=null;
      const result=await this.root.workspace.runConsent(grant,()=>still()&&fence(),async()=>{
        observed=await this.source.refresh(grant,selection.orderId);return observed;
      });
      const c=result as CurrentCompletion|null;
      if(!observed||result!==observed||!c||!still()||!fence()||!this.source.isCurrent(c))return null;
      const completionLive=()=>still()&&this.source.isCurrent(c);
      const h=await this.root.discover(selection.orderId,completionLive);
      if(!h||!completionLive()||!this.root.isHintCurrent(h))return null;
      this.active={hint:Object.freeze({...h}),live:completionLive};
      return {...h};
    }catch{return null;}
    finally{this.flight=false;if(this.epoch===epoch&&!this.active)this.invalidate();}
  }
}
