import type {FleetLeasePreferenceClient} from './fleetLeasePreferenceClient.ts';
import type {PreferenceGrant} from './fleetLeaseReminderPreferenceEditor.ts';
import {liveLeasePreferenceGrant,type TimedLeasePreferenceGrant} from './fleetLeasePreferenceTransport.ts';

export type LeaseCabinetIdentity={actorId:string;token:string;authorityEpoch:number};
type Notice='draft_lost'|'unconfirmed';
type Boundary='hard'|'suspend';
export type LeaseCabinetConnection={
  client:FleetLeasePreferenceClient;
  discover(actorId:string,generation:number,current:()=>boolean):Promise<TimedLeasePreferenceGrant|null>;
  dispose():void;
};
type Dependencies={
  identity():LeaseCabinetIdentity|null;
  available():boolean;
  now():number;
  connect(resolve:(token:string)=>TimedLeasePreferenceGrant|null,boundary:(kind:Boundary)=>void):LeaseCabinetConnection;
};
const uuid=(v:unknown):v is string=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const time=(v:unknown):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=0;
const valid=(v:LeaseCabinetIdentity|null):v is LeaseCabinetIdentity=>!!v&&uuid(v.actorId)&&
  typeof v.token==='string'&&/^[A-Za-z0-9._~+\/=-]{1,512}$/.test(v.token)&&time(v.authorityEpoch);
const sameIdentity=(a:LeaseCabinetIdentity|null,b:LeaseCabinetIdentity|null)=>!!a&&!!b&&
  a.actorId===b.actorId&&a.token===b.token&&a.authorityEpoch===b.authorityEpoch;
const sameScope=(a:PreferenceGrant,b:PreferenceGrant)=>a.actorId===b.actorId&&
  a.sessionEpoch===b.sessionEpoch&&a.scopeEpoch===b.scopeEpoch&&a.canEdit===b.canEdit;
export type LeaseCabinetStatus='hidden'|'unavailable'|'discovering'|'settling'|'active';

/** One instance per authenticated workspace. Identity must come from the
 * parent's independently verified, current owner context; authorityEpoch
 * must change on every login/scope/policy transition, including ABA.
 * No storage, automatic discovery, draft restoration or POST replay. */
export class FleetLeasePreferenceRoot{
  private readonly connection:LeaseCabinetConnection;
  private identity:LeaseCabinetIdentity|null=null;
  private lease:TimedLeasePreferenceGrant|null=null;
  private warning:{scope:PreferenceGrant;notice:Notice}|null=null;
  private version=0;
  private generation=0;
  private discovering=false;
  private disposed=false;
  constructor(private readonly d:Dependencies){
    this.connection=d.connect(token=>this.resolve(token),kind=>this.boundary(kind));
  }
  get client(){return this.connection.client;}
  subscribe(fn:()=>void){return this.client.subscribe(fn);}
  private current(){
    if(this.disposed)return null;
    try{const p=this.d.identity();return valid(p)?{...p}:null;}catch{return null;}
  }
  private observe(){
    const next=this.current();
    if(!sameIdentity(this.identity,next)&&(this.identity!==null||next!==null)){
      this.identity=next;this.lease=null;this.warning=null;++this.version;
    }
    return next;
  }
  private available(){try{return this.d.available()===true;}catch{return false;}}
  private retire(){
    if(!this.lease)return;
    const notice=this.client.pendingLossNotice();
    if(notice)this.warning={scope:{...this.lease.grant},notice};
    this.lease=null;++this.version;
  }
  private boundary(kind:Boundary){
    this.observe();
    if(kind==='hard'){
      this.lease=null;this.warning=null;this.identity=null;
    }else this.retire();
    ++this.version;
  }
  /** Explicit parent notification is mandatory even if identity later
   * returns to the same value. Does not release in-flight transports. */
  invalidate(){this.boundary('hard');this.client.invalidate();}
  refresh(){this.observe();this.client.refreshView();}
  private resolve(token:string):TimedLeasePreferenceGrant|null{
    const p=this.observe();
    if(!p||p.token!==token||!this.lease)return null;
    let live:PreferenceGrant|null=null;
    try{live=liveLeasePreferenceGrant(this.lease,this.d.now());}catch{/* fail closed */}
    if(!live||!this.available()){this.retire();return null;}
    return {grant:live,expiresAt:this.lease.expiresAt};
  }
  status():LeaseCabinetStatus{
    const p=this.observe();
    if(!p)return 'hidden';
    const lease=this.resolve(p.token);
    if(!this.available())return 'hidden';
    if(this.discovering)return 'discovering';
    if(lease)return 'active';
    return this.client.hasPendingOperation()?'settling':'unavailable';
  }
  bind(){
    const status=this.status(),version=this.version;
    return {status,discover:async()=>status==='unavailable'&&this.version===version&&
      this.status()==='unavailable'&&this.version===version?this.discover():false};
  }
  async discover():Promise<boolean>{
    if(this.status()!=='unavailable'||this.generation>=Number.MAX_SAFE_INTEGER)return false;
    const expected=this.identity;
    if(!expected)return false;
    const generation=++this.generation,version=++this.version;
    this.discovering=true;
    const guard=()=>!this.disposed&&this.version===version&&
      sameIdentity(expected,this.observe())&&this.version===version&&this.available()&&!this.client.hasPendingOperation();
    try{
      // Invoke before notifying observers, then recheck on return.
      const pending=this.connection.discover(expected.actorId,generation,guard);
      this.client.refreshView();
      const result=await pending;
      if(!guard()||!result)return false;
      const grant=liveLeasePreferenceGrant(result,this.d.now());
      if(!grant||grant.actorId!==expected.actorId||grant.generation!==generation)return false;
      const warning=this.warning;
      this.lease={grant:{...grant},expiresAt:result.expiresAt};
      this.warning=null;
      ++this.version;
      this.client.invalidate();
      if(warning&&sameScope(warning.scope,grant))this.client.restoreLossNotice(grant,warning.notice);
      return this.resolve(expected.token)?.grant.generation===generation;
    }catch{return false;}
    finally{this.discovering=false;this.client.refreshView();}
  }
  dispose(){
    if(this.disposed)return;
    this.disposed=true;this.lease=null;this.warning=null;this.identity=null;++this.version;
    this.connection.dispose();
  }
}
