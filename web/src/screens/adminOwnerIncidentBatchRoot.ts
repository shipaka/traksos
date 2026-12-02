import {incidentBatchGrant,IncidentBatchCoordinator,type BatchGrant,type BatchDependencies} from './adminOwnerIncidentBatchView.ts';
type Snapshot={grant:BatchGrant;coordinator:IncidentBatchCoordinator}|null;
export type IncidentBatchRootDependencies={
  // Parent must validate a fresh dedicated capability, exact current session
  // and a never-reused generation, not merely an admin role.
  isCurrent:(grant:BatchGrant)=>boolean;
  create:(grant:BatchGrant,current:(grant:BatchGrant)=>boolean)=>BatchDependencies;
};
const same=(a:BatchGrant,b:BatchGrant)=>a.actorId===b.actorId&&a.generation===b.generation;
/** Retain this instance above the cabinet route. Never replace it to bypass
 * a pending flight. Only the authenticated parent can supply a new grant. */
export class IncidentBatchRoot{
  private entry:Snapshot=null;
  private draining:IncidentBatchCoordinator|null=null;
  private retired=new Set<string>();
  private closed=false;
  private readonly listeners=new Set<()=>void>();
  constructor(private readonly deps:IncidentBatchRootDependencies){}
  private key(g:BatchGrant){return g.actorId+':'+g.generation;}
  private allowed(g:BatchGrant){try{return this.deps.isCurrent({...g})===true;}catch{return false;}}
  subscribe(listener:()=>void){this.listeners.add(listener);return ()=>{this.listeners.delete(listener);};}
  private emit(){for(const f of [...this.listeners]){try{f();}catch{/* observers cannot authorize work */}}}
  isCurrent=(g:BatchGrant)=>!this.closed&&!!this.entry&&same(this.entry.grant,g)&&
    !this.retired.has(this.key(g))&&this.allowed(g);
  snapshot():Snapshot{
    const e=this.entry;
    return e&&this.isCurrent(e.grant)?{grant:{...e.grant},coordinator:e.coordinator}:null;
  }
  invalidate(){
    const e=this.entry;this.entry=null;
    if(e){this.retired.add(this.key(e.grant));this.draining=e.coordinator;e.coordinator.invalidate();}
    // Never evict retired generations to make an old capability valid again.
    if(this.retired.size>=1024)this.closed=true;
    this.emit();
  }
  async open(raw:unknown,actorId:string):Promise<boolean>{
    const g=incidentBatchGrant(raw,actorId);
    if(this.closed||!g||this.retired.has(this.key(g))||!this.allowed(g))return false;
    if(this.entry&&same(this.entry.grant,g))return this.isCurrent(g);
    if(this.entry)this.invalidate();
    if(this.closed||this.draining&&!this.draining.isDrained())return false;
    this.draining=null;
    if(!this.allowed(g))return false;
    let c:IncidentBatchCoordinator;
    try{c=new IncidentBatchCoordinator(g,this.deps.create({...g},this.isCurrent));}
    catch{this.retired.add(this.key(g));if(this.retired.size>=1024)this.closed=true;return false;}
    this.entry={grant:g,coordinator:c};
    // Start local pending inspection before publishing the card. No network
    // request or command is issued by this read.
    const inspection=c.inspectPending();this.emit();
    await inspection;
    if(!this.isCurrent(g)){if(this.entry?.coordinator===c)this.invalidate();return false;}
    this.emit();return true;
  }
}
