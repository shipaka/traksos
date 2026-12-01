import {LEASE_CALENDAR_MAX_AGE_MS,leaseCalendarView,validLeaseCalendarContext,
  sameLeaseCalendarContext,type LeaseCalendarContext,type LeaseCalendarEnvelope} from './fleetLeaseCalendarView.ts';

export type LeaseCalendarSnapshot={
  grant:LeaseCalendarContext|null;current:LeaseCalendarContext|null;
  envelope:LeaseCalendarEnvelope|null;nowMs:number;loading:boolean;requiresGrant:boolean;
};
export type LeaseCalendarRead=(context:LeaseCalendarContext)=>Promise<unknown>;
const sameGrantEpoch=(a:LeaseCalendarContext,b:LeaseCalendarContext)=>
  a.actorId===b.actorId&&a.sessionEpoch===b.sessionEpoch&&a.scopeEpoch===b.scopeEpoch;
const safeTime=(n:number)=>Number.isSafeInteger(n)&&n>=0;
export const LEASE_CALENDAR_REQUEST_MAX_MS=12_000;

/** Memory-only candidate. Parent owns live capability issuance and transport.
 * Parent generation is a monotonic grant revision; request generation below
 * is independent. A revoked grant cannot be restored by changing dates.
 */
export class FleetLeaseCalendarLifecycle {
  private snapshot:LeaseCalendarSnapshot={grant:null,current:null,envelope:null,nowMs:0,loading:false,requiresGrant:true};
  private lastGrant:LeaseCalendarContext|null=null;
  private blocked=false;
  private serial=0;
  private listeners=new Set<()=>void>();
  constructor(private clock:()=>number){}
  getSnapshot=()=>this.snapshot;
  subscribe=(listener:()=>void)=>{this.listeners.add(listener);return ()=>{this.listeners.delete(listener);};};
  private publish(value:LeaseCalendarSnapshot){
    this.snapshot=value;
    for(const listener of this.listeners)listener();
  }
  private clear(grant:LeaseCalendarContext|null,requiresGrant:boolean){
    ++this.serial;
    this.publish({grant:grant?{...grant}:null,current:grant?{...grant,generation:this.serial}:null,envelope:null,
      nowMs:this.clock(),loading:false,requiresGrant});
  }
  setGrant(grant:LeaseCalendarContext|null){
    if(!validLeaseCalendarContext(grant)){this.invalidate();return;}
    const g={...grant};
    if(this.lastGrant&&sameGrantEpoch(this.lastGrant,g)){
      if(g.generation<this.lastGrant.generation||
        (this.blocked&&g.generation<=this.lastGrant.generation))return;
    }
    if(this.snapshot.grant&&sameLeaseCalendarContext(this.snapshot.grant,g))return;
    this.lastGrant=g;this.blocked=false;this.clear(g,false);
  }
  invalidate(){
    if(this.snapshot.grant)this.lastGrant={...this.snapshot.grant};
    this.blocked=true;this.clear(null,true);
  }
  // Cancel pending data on component cleanup without reviving a blocked grant.
  // React development effect replay can reuse the same controller instance.
  suspend(){this.clear(this.snapshot.grant,this.snapshot.requiresGrant);}
  expire(){
    const s=this.snapshot,now=this.clock();
    if(s.loading&&(!safeTime(now)||now<s.nowMs||now-s.nowMs>=LEASE_CALENDAR_REQUEST_MAX_MS)){
      this.clear(s.grant,false);return;
    }
    if(s.envelope&&(!safeTime(now)||now<s.envelope.receivedAtMs||
      now-s.envelope.receivedAtMs>=LEASE_CALENDAR_MAX_AGE_MS))this.clear(s.grant,false);
  }
  async refresh(read:LeaseCalendarRead):Promise<void>{
    const grant=this.snapshot.grant;
    if(!grant||this.blocked)return;
    const start=this.clock();
    if(!safeTime(start)){this.invalidate();return;}
    const serial=++this.serial;
    const context={...grant,generation:serial};
    this.publish({grant:{...grant},current:context,envelope:null,nowMs:start,loading:true,requiresGrant:false});
    try{
      const payload=await read({...context});
      if(serial!==this.serial)return;
      const now=this.clock();
      if(!safeTime(now)||now<start||now-start>=LEASE_CALENDAR_REQUEST_MAX_MS){this.clear(grant,false);return;}
      const envelope={context:{...context},receivedAtMs:now,payload};
      const decoded=leaseCalendarView(context,envelope,now,true);
      // Retain only validated, reconstructed fields; do not retain raw extras.
      this.publish({grant:{...grant},current:context,
        envelope:decoded.status==='complete'?{...envelope,payload:decoded}:null,
        nowMs:now,loading:false,requiresGrant:false});
    }catch{
      if(serial===this.serial)this.clear(grant,false);
    }
  }
}
