import {adminAuditSignalView,AUDIT_CARD_MAX_AGE_MS,type AuditCardScope,type AuditCardEnvelope} from './adminAuditSignalView.ts';

// The parent must issue a new local serial for each independently verified grant.
// Local markers are opaque non-secret values; they never replace server ACL.
export type AuditOwnerGrant=Omit<AuditCardScope,'requestGeneration'>&{
  serial:number;verifiedAtMs:number;expiresAtMs:number;
};
export type AuditReadTicket=Readonly<{scope:Readonly<AuditCardScope>;startedAtMs:number}>;
export type AuditLifecycleSnapshot={current:AuditCardScope|null;envelope:AuditCardEnvelope|null;deadlineMs:number|null};
const uint=(v:unknown):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=0;
const time=(v:unknown):v is number=>uint(v)&&v<=8640000000000000;
const marker=(v:unknown):v is string=>typeof v==='string'&&v.length>0&&v.length<=160&&v.trim()===v&&!/[\u0000-\u001f\u007f]/.test(v);
const empty=():AuditLifecycleSnapshot=>({current:null,envelope:null,deadlineMs:null});
function valid(g:AuditOwnerGrant,now:number){
  return !!g&&uint(g.serial)&&marker(g.ownerCapability)&&marker(g.sessionGeneration)&&
    time(g.fromMs)&&time(g.toMs)&&g.toMs>g.fromMs&&g.toMs-g.fromMs<=31*86400000&&g.fromMs%(g.toMs-g.fromMs)===0&&
    time(g.verifiedAtMs)&&time(g.expiresAtMs)&&g.verifiedAtMs<=now&&now<g.expiresAtMs&&
    g.expiresAtMs-g.verifiedAtMs<=AUDIT_CARD_MAX_AGE_MS;
}

/** Memory-only candidate. No I/O, timers, storage, retry, or user-facing actions.
 * All times other than the report interval use the same integer monotonic clock.
 */
export class AdminAuditSignalLifecycle{
  private grant:AuditOwnerGrant|null=null;
  private active:AuditReadTicket|null=null;
  private envelope:AuditCardEnvelope|null=null;
  private generation=0;
  private lastSerial=-1;
  private lastNow=-1;
  private foreground=false;
  private connected=false;
  invalidate():void{this.grant=null;this.active=null;this.envelope=null;}
  private tick(now:number):boolean{
    if(!time(now)||now<this.lastNow){this.invalidate();return false;}
    this.lastNow=now;
    if(this.grant&&now>=this.grant.expiresAtMs)this.invalidate();
    if(this.active&&now-this.active.startedAtMs>=AUDIT_CARD_MAX_AGE_MS)this.active=null;
    if(this.envelope&&now-this.envelope.startedAtMs>=AUDIT_CARD_MAX_AGE_MS)this.envelope=null;
    return true;
  }
  environment(foreground:boolean,connected:boolean,now:number):void{
    this.foreground=foreground===true;this.connected=connected===true;
    this.tick(now);
    if(!this.foreground||!this.connected)this.invalidate();
  }
  // An old grant cannot restore access after logout, offline, or background.
  authorize(g:AuditOwnerGrant,now:number):boolean{
    if(!this.tick(now)||!this.foreground||!this.connected||!valid(g,now)||g.serial<=this.lastSerial){
      this.invalidate();return false;
    }
    this.invalidate();this.lastSerial=g.serial;this.grant={...g};return true;
  }
  private scope():AuditCardScope|null{
    const g=this.grant;if(!g)return null;
    return {ownerCapability:g.ownerCapability,sessionGeneration:g.sessionGeneration,
      requestGeneration:this.generation,fromMs:g.fromMs,toMs:g.toMs};
  }
  start(now:number):AuditReadTicket|null{
    if(!this.tick(now)||!this.grant||!this.foreground||!this.connected)return null;
    if(this.generation>=Number.MAX_SAFE_INTEGER){this.invalidate();return null;}
    this.generation++;
    const scope=this.scope()!;
    this.envelope=null;
    this.active=Object.freeze({scope:Object.freeze(scope),startedAtMs:now});
    return this.active;
  }
  // Object identity, not caller-supplied generation alone, identifies the
  // one permitted callback. A stale completion cannot clear a newer result.
  complete(ticket:AuditReadTicket,payload:unknown,now:number):boolean{
    if(!this.tick(now)||!this.grant||this.active!==ticket)return false;
    this.active=null;
    const current=this.scope()!;
    const candidate:AuditCardEnvelope={scope:{...ticket.scope},startedAtMs:ticket.startedAtMs,receivedAtMs:now,payload};
    const view=adminAuditSignalView(current,candidate,now,this.foreground,this.connected);
    if(view.status!=='available'){this.envelope=null;return false;}
    // Retain only newly projected aggregate data, never the input object.
    this.envelope={...candidate,payload:{status:'available',coverage:'mapped_actions_only',
      fromMs:view.fromMs,toMs:view.toMs,counts:view.counts,unattributedEvents:view.unattributedEvents}};
    return true;
  }
  fail(ticket:AuditReadTicket,now:number):void{
    if(this.tick(now)&&this.active===ticket){this.active=null;this.envelope=null;}
  }
  snapshot(now:number):AuditLifecycleSnapshot{
    if(!this.tick(now)||!this.foreground||!this.connected||!this.grant)return empty();
    const current=this.scope();
    const e=this.envelope;
    const requestStart=e?.startedAtMs??this.active?.startedAtMs;
    const deadlineMs=Math.min(this.grant.expiresAtMs,requestStart===undefined?Infinity:requestStart+AUDIT_CARD_MAX_AGE_MS);
    return {current,envelope:e?JSON.parse(JSON.stringify(e)) as AuditCardEnvelope:null,deadlineMs};
  }
}
