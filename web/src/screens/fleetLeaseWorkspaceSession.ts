import type {LeaseCalendarContext} from './fleetLeaseCalendarView.ts';
import {liveLeaseWorkspaceProof,type LeaseWorkspaceProof} from './fleetLeaseWorkspaceTransport.ts';

type Dependencies={actorId:string;token:()=>string|null;available:()=>boolean;now:()=>number;
  discover:(token:string,actorId:string,generation:number,current:()=>boolean)=>Promise<LeaseWorkspaceProof|null>;
  read:(token:string,c:LeaseCalendarContext,current:()=>boolean)=>Promise<unknown>};
type State={proof:LeaseWorkspaceProof|null;pending:boolean;failed:boolean};
export const leaseWorkspaceDefaultRange=(today:string)=>{
  const end=new Date(Date.parse(today+'T00:00:00Z')+30*86400000);
  const to=Number.isFinite(end.getTime())?end.toISOString().slice(0,10):today;
  return {from:today,to:/^\d{4}-\d{2}-\d{2}$/.test(to)?to:today};
};
/** Retains only a live in-memory proof for one exact authenticated workspace.
 * No storage, automatic read, refresh, draft replay or token-only authorization. */
export class FleetLeaseWorkspaceSession{
  private state:State={proof:null,pending:false,failed:false};
  private generation=0;
  private bearer:string|null=null;
  private listeners=new Set<()=>void>();
  constructor(private readonly d:Dependencies){}
  snapshot=()=>this.state;
  subscribe=(listener:()=>void)=>{this.listeners.add(listener);return ()=>{this.listeners.delete(listener);};};
  private publish(next:State){this.state=next;for(const listener of this.listeners)listener();}
  private available(){try{return this.d.available()===true;}catch{return false;}}
  proof(){
    const p=this.state.proof;
    return this.available()&&this.bearer!==null&&this.d.token()===this.bearer&&
      liveLeaseWorkspaceProof(p,this.d.now())?p:null;
  }
  identity(){
    const p=this.proof();
    return p&&this.bearer?{actorId:p.actorId,token:this.bearer,authorityEpoch:p.generation}:null;
  }
  invalidate(){
    ++this.generation;this.bearer=null;
    this.publish({proof:null,pending:this.state.pending,failed:false});
  }
  expire(){
    if(this.state.proof&&!this.proof())this.invalidate();
  }
  async confirm():Promise<LeaseWorkspaceProof|null>{
    if(this.state.pending||!this.available())return null;
    const token=this.d.token();if(!token)return null;
    const generation=++this.generation;this.bearer=null;
    this.publish({proof:null,pending:true,failed:false});
    const current=()=>this.generation===generation&&this.available()&&this.d.token()===token;
    try{
      const p=await this.d.discover(token,this.d.actorId,generation,current);
      if(!current())return null;
      if(!p||p.actorId!==this.d.actorId||p.generation!==generation||!liveLeaseWorkspaceProof(p,this.d.now())){
        this.publish({proof:null,pending:true,failed:true});return null;
      }
      this.bearer=token;this.publish({proof:p,pending:true,failed:false});return p;
    }catch{
      if(current())this.publish({proof:null,pending:true,failed:true});
      return null;
    }finally{this.publish({...this.state,pending:false});}
  }
  async read(c:LeaseCalendarContext):Promise<unknown>{
    const p=this.proof(),token=this.bearer;
    const current=()=>this.proof()===p&&this.bearer===token;
    if(!p||!token||c.actorId!==p.actorId||c.sessionEpoch!==p.sessionEpoch||c.scopeEpoch!==p.scopeEpoch||!current())
      throw Error('lease workspace proof changed');
    const result=await this.d.read(token,c,current);
    if(!current())throw Error('lease workspace proof changed');
    return result;
  }
}
