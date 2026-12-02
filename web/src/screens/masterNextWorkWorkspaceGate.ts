import type {MasterHintGrant} from './masterNextWorkHintView.ts';
import {decodeConsent,validConsentGrant,type ConsentGrant} from './masterNextWorkConsentView.ts';

const same=(a:ConsentGrant,b:ConsentGrant)=>a.actorId===b.actorId&&a.sessionMarker===b.sessionMarker&&a.generation===b.generation;
const sameHint=(a:MasterHintGrant,b:MasterHintGrant)=>a.masterId===b.masterId&&a.sessionMarker===b.sessionMarker&&
  a.generation===b.generation&&a.completedOrderId===b.completedOrderId;
const uuid=(x:unknown)=>typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(x);
const safe=(x:number)=>Number.isSafeInteger(x)&&x>=0;
const unknown=()=>({kind:'unknown'} as const);

/** Retain one instance in the authenticated root across panel remounts.
 * Parent must independently verify every new scope/hint grant; this is a
 * local consistency fence, not authority to discover or accept orders. */
export class MasterNextWorkWorkspaceGate{
  private scope:ConsentGrant|null=null;
  private hint:MasterHintGrant|null=null;
  private hintLease:(()=>boolean)|null=null;
  private highestScope=-1;
  private highestHint=-1;
  private epoch=0;
  private hintEpoch=0;
  private flight=false;
  private readbackRequired=false;
  private writeEpoch=0;
  bind(g:ConsentGrant):boolean{
    if(!validConsentGrant(g))return false;
    if(this.scope&&same(this.scope,g))return true;
    if(g.generation<=this.highestScope)return false;
    this.invalidate();
    this.scope=Object.freeze({...g});this.highestScope=g.generation;
    return true;
  }
  invalidate(){
    this.epoch++;this.scope=null;this.revokeHint();
    // Never clear flight before the underlying request actually settles.
  }
  revokeHint(){this.hintEpoch++;this.hint=null;this.hintLease=null;}
  /** Snapshot before a preliminary read; revocation never restores it. */
  captureHintFence():()=>boolean{const e=this.hintEpoch;return ()=>e===this.hintEpoch&&!this.readbackRequired;}
  consentAllowed(g:ConsentGrant):boolean{return !!this.scope&&validConsentGrant(g)&&same(this.scope,g);}
  installHint(g:ConsentGrant,h:MasterHintGrant,lease?:()=>boolean):boolean{
    if(this.readbackRequired||!this.consentAllowed(g)||h.enabled!==true||h.masterId!==g.actorId||
      h.sessionMarker!==g.sessionMarker||!uuid(h.completedOrderId)||!safe(h.generation)||
      h.generation<=this.highestHint||this.flight)return false;
    this.revokeHint();
    this.hint=Object.freeze({...h});this.highestHint=h.generation;this.hintLease=lease??null;
    return true;
  }
  hintAllowed(h:MasterHintGrant):boolean{
    try{if(this.hintLease&&this.hintLease()!==true){this.revokeHint();return false;}}catch{this.revokeHint();return false;}
    return !this.readbackRequired&&!!this.scope&&!!this.hint&&h.enabled===true&&sameHint(this.hint,h)&&
      h.masterId===this.scope.actorId&&h.sessionMarker===this.scope.sessionMarker;
  }
  async runConsent(g:ConsentGrant,live:()=>boolean,task:()=>Promise<unknown>):Promise<unknown>{
    return this.run(()=>this.consentAllowed(g)&&live()===true,task);
  }
  /** A submitted write is not current-state evidence. Retain the fence even
   * across panel and scope invalidation; a new account can clear it only
   * through its own explicit authenticated read, never the old response. */
  needsConsentReadback():boolean{return this.readbackRequired;}
  async runConsentWrite(g:ConsentGrant,live:()=>boolean,task:()=>Promise<unknown>):Promise<unknown>{
    try{
      if(!this.consentAllowed(g)||live()!==true)return unknown();
      if(this.readbackRequired)return unknown();
      this.writeEpoch++;this.readbackRequired=true;this.revokeHint();
      return this.run(()=>this.consentAllowed(g)&&live()===true,task);
    }catch{return unknown();}
  }
  async runConsentRead(g:ConsentGrant,live:()=>boolean,task:()=>Promise<unknown>):Promise<unknown>{
    const write=this.writeEpoch,scope=this.epoch;
    const result=await this.runConsent(g,live,task);
    try{
      const snapshot=decodeConsent(result);
      if(!snapshot||scope!==this.epoch||write!==this.writeEpoch||
        !this.consentAllowed(g)||live()!==true)return unknown();
      this.readbackRequired=false;
      // A manual read is newer evidence, even if it reports disabled.
      this.revokeHint();
      return snapshot;
    }catch{return unknown();}
  }
  async runHint(h:MasterHintGrant,live:()=>boolean,task:()=>Promise<unknown>):Promise<unknown>{
    const e=this.hintEpoch;
    return this.run(()=>e===this.hintEpoch&&this.hintAllowed(h)&&live()===true,task);
  }
  /** Explicit discovery cannot install a grant across a concurrent revocation. */
  async discoverHint(g:ConsentGrant,live:()=>boolean,task:(still:()=>boolean)=>Promise<unknown>,
    project:(result:unknown)=>{grant:MasterHintGrant;lease:()=>boolean}|null):Promise<MasterHintGrant|null>{
    const e=this.hintEpoch;
    try{
      const still=()=>!this.readbackRequired&&e===this.hintEpoch&&this.consentAllowed(g)&&live()===true;
      const result=await this.run(still,()=>task(still));
      if(this.readbackRequired||e!==this.hintEpoch||!this.consentAllowed(g)||live()!==true)return null;
      const p=project(result);
      if(!p||p.lease()!==true||!this.installHint(g,p.grant,p.lease))return null;
      return {...p.grant};
    }catch{return null;}
  }
  private async run(allowed:()=>boolean,task:()=>Promise<unknown>):Promise<unknown>{
    try{
      if(this.flight||!allowed())return unknown();
      const e=this.epoch;this.flight=true;
      try{
        const result=await task();
        return this.epoch===e&&allowed()?result:unknown();
      }finally{this.flight=false;}
    }catch{return unknown();}
  }
}
