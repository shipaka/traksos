import {decodeIncidentBatchCapability,type IncidentBatchCapability} from './adminOwnerIncidentBatchCapability.ts';
import {IncidentBatchRoot} from './adminOwnerIncidentBatchRoot.ts';
import {incidentBatchGrant,type BatchGrant,type BatchDependencies} from './adminOwnerIncidentBatchView.ts';

export type BatchAccessScope={actorId:string;sessionGeneration:string};
type Entry={scope:BatchAccessScope;grant:BatchGrant;capability:IncidentBatchCapability};
type Dependencies={
  isCurrent:(s:BatchAccessScope)=>boolean;
  read:(s:BatchAccessScope,current:()=>boolean)=>Promise<unknown>;
  newGeneration:()=>string;
  create:(g:BatchGrant,current:(g:BatchGrant)=>boolean,capability:IncidentBatchCapability)=>BatchDependencies;
};
const sameScope=(a:BatchAccessScope,b:BatchAccessScope)=>a.actorId===b.actorId&&a.sessionGeneration===b.sessionGeneration;
const sameGrant=(a:BatchGrant,b:BatchGrant)=>a.actorId===b.actorId&&a.generation===b.generation;
function checkedScope(s:BatchAccessScope):BatchAccessScope|null{
  const g=incidentBatchGrant({actorId:s.actorId,generation:s.sessionGeneration},s.actorId);
  return g?{actorId:g.actorId,sessionGeneration:g.generation}:null;
}
/** Access discovery and retained root have independent local generations.
 * No server binding is a local generation or stored in browser persistence. */
export class IncidentBatchAccess{
  readonly root:IncidentBatchRoot;
  private entry:Entry|null=null;
  private pending=false;
  private discovering:BatchAccessScope|null=null;
  private revision=0;
  private issued=new Set<string>();
  private readonly listeners=new Set<()=>void>();
  constructor(private readonly deps:Dependencies){
    this.root=new IncidentBatchRoot({
      isCurrent:g=>this.currentGrant(g),
      create:(g,current)=>{
        const e=this.entry;
        if(!e||!this.currentGrant(g))throw Error('batch_access_changed');
        return deps.create(g,current,{...e.capability});
      }
    });
  }
  subscribe(f:()=>void){this.listeners.add(f);return ()=>{this.listeners.delete(f);};}
  private emit(){for(const f of [...this.listeners]){try{f();}catch{/* observers do not grant access */}}}
  private allowed(s:BatchAccessScope){try{return this.deps.isCurrent({...s})===true;}catch{return false;}}
  private currentGrant(g:BatchGrant){
    return !!this.entry&&sameGrant(this.entry.grant,g)&&this.allowed(this.entry.scope);
  }
  snapshot(s:BatchAccessScope):BatchGrant|null{
    const e=this.entry;
    return e&&sameScope(e.scope,s)&&this.currentGrant(e.grant)?{...e.grant}:null;
  }
  invalidate(){
    ++this.revision;this.entry=null;this.root.invalidate();this.emit();
  }
  retain(s:BatchAccessScope|null){
    if(!s||!this.allowed(s)||(this.entry&&!sameScope(this.entry.scope,s))||
      (this.discovering&&!sameScope(this.discovering,s)))this.invalidate();
  }
  async discover(raw:BatchAccessScope):Promise<boolean>{
    const s=checkedScope(raw);
    if(!s||!this.allowed(s)||this.pending||this.issued.size>=1024)return false;
    this.pending=true;this.discovering=s;
    const n=this.revision+1;this.invalidate();
    const current=()=>this.revision===n&&this.allowed(s);
    try{
      if(!current())return false;
      const response=await this.deps.read({...s},current);
      if(!current())return false;
      const capability=decodeIncidentBatchCapability(response,s.actorId);
      const grant=incidentBatchGrant({actorId:s.actorId,generation:this.deps.newGeneration()},s.actorId);
      if(!capability||!grant||this.issued.has(grant.generation)||!current())return false;
      this.issued.add(grant.generation);
      this.entry={scope:s,grant,capability};
      this.emit();return true;
    }catch{return false;}finally{this.pending=false;this.discovering=null;}
  }
}
