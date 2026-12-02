export type LeaseReminderHealth={businessDay:string;total:number;pending:number;running:number;done:number;
  exhausted:number;ready:number;expired:number};
export type LeaseMonitorIdentity={actorId:string;token:string;authorityEpoch:number};
export type LeaseMonitorView={status:'hidden'|'idle'|'loading'|'unavailable'}|{status:'ready';value:LeaseReminderHealth};
const fields=['total','pending','running','done','exhausted','ready','expired'] as const;
const uuid=(v:unknown):v is string=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const count=(n:unknown):n is number=>typeof n==='number'&&Number.isSafeInteger(n)&&n>=0;
function day(v:unknown):v is string{
  if(typeof v!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(v)||v.startsWith('0000'))return false;
  const n=Date.parse(v+'T00:00:00Z');return Number.isFinite(n)&&new Date(n).toISOString().slice(0,10)===v;
}
export function decodeLeaseReminderHealth(raw:unknown):LeaseReminderHealth|null{
  if(!raw||typeof raw!=='object'||Array.isArray(raw))return null;
  const r=raw as Record<string,unknown>;
  if(Object.keys(r).length!==8||!day(r.businessDay)||!fields.every(f=>Object.prototype.hasOwnProperty.call(r,f)&&count(r[f])))return null;
  const v={businessDay:r.businessDay,total:r.total as number,pending:r.pending as number,running:r.running as number,
    done:r.done as number,exhausted:r.exhausted as number,ready:r.ready as number,expired:r.expired as number};
  return v.total===v.pending+v.running+v.done+v.exhausted&&v.ready<=v.pending&&v.expired<=v.running?v:null;
}
const valid=(i:LeaseMonitorIdentity|null):i is LeaseMonitorIdentity=>!!i&&uuid(i.actorId)&&
  typeof i.token==='string'&&/^[A-Za-z0-9._~+\/=-]{1,512}$/.test(i.token)&&count(i.authorityEpoch);
const same=(a:LeaseMonitorIdentity|null,b:LeaseMonitorIdentity|null)=>!!a&&!!b&&a.actorId===b.actorId&&
  a.token===b.token&&a.authorityEpoch===b.authorityEpoch;
type Dependencies={identity:()=>LeaseMonitorIdentity|null;available:()=>boolean;now:()=>number;
  origin:string;apiBase:string;fetch:(url:string,init:RequestInit)=>Promise<Response>};
const path='/api/admin/fleet/lease-reminder-health';
/** Memory-only controller. Parent must supply independently verified admin
 * identity and invalidate on each authority transition, even token ABA.
 * No mount-time request, polling, automatic replay or raw server error. */
export class FleetLeaseReminderAdminClient{
  private current:LeaseMonitorIdentity|null=null;
  private generation=0;
  private busy=false;
  private disposed=false;
  private value:LeaseReminderHealth|null=null;
  private expiresAt=0;
  private failed=false;
  private listeners=new Set<()=>void>();
  private abort:AbortController|null=null;
  constructor(private readonly d:Dependencies){}
  private clear(){this.value=null;this.expiresAt=0;this.failed=false;++this.generation;this.abort?.abort();}
  private observe(){
    let next:LeaseMonitorIdentity|null=null;
    try{const p=this.d.identity();if(!this.disposed&&this.d.available()===true&&valid(p))next={...p};}catch{/* deny */}
    if(!same(this.current,next)&&(this.current!==null||next!==null)){this.clear();this.current=next;}
    if(this.value){
      try{const t=this.d.now();if(!Number.isFinite(t)||t>=this.expiresAt||t<this.expiresAt-30_000)this.value=null;}
      catch{this.value=null;}
    }
    return next;
  }
  private emit(){for(const f of [...this.listeners]){try{f();}catch{/* passive observer */}}}
  subscribe(f:()=>void){this.listeners.add(f);return ()=>{this.listeners.delete(f);};}
  refreshView(){this.observe();this.emit();}
  invalidate(){this.clear();this.current=null;this.emit();}
  dispose(){this.disposed=true;this.invalidate();this.listeners.clear();}
  view():LeaseMonitorView{
    if(!this.observe())return {status:'hidden'};
    if(this.busy)return {status:'loading'};
    if(this.value)return {status:'ready',value:{...this.value}};
    return {status:this.failed?'unavailable':'idle'};
  }
  bind(){
    const view=this.view(),generation=this.generation;
    return {view,refresh:async()=>view.status!=='hidden'&&view.status!=='loading'&&
      !!this.observe()&&generation===this.generation?this.refresh():false};
  }
  async refresh():Promise<boolean>{
    const expected=this.observe();
    if(!expected||this.busy)return false;
    this.clear();this.busy=true;
    const generation=this.generation,abort=new AbortController();this.abort=abort;
    const guard=()=>!abort.signal.aborted&&this.generation===generation&&same(expected,this.observe())&&this.generation===generation;
    const timer=setTimeout(()=>abort.abort(),12_000);
    try{
      const origin=new URL(this.d.origin),base=new URL(this.d.apiBase||this.d.origin,this.d.origin);
      if(origin.protocol!=='https:'||origin.origin!==this.d.origin||base.origin!==origin.origin||
        base.username||base.password||base.pathname!=='/'||base.search||base.hash)throw Error('health unavailable');
      if(!guard())return false;
      this.emit();if(!guard())return false;
      const response=await this.d.fetch(origin.origin+path,{method:'GET',headers:{authorization:'Bearer '+expected.token,
        accept:'application/json'},cache:'no-store',credentials:'omit',redirect:'error',referrerPolicy:'no-referrer',signal:abort.signal});
      if(!guard()||!response.ok||response.redirected)throw Error('health unavailable');
      const raw=await response.text();
      if(!guard()||raw.length>4096)throw Error('health unavailable');
      const v=decodeLeaseReminderHealth(JSON.parse(raw)),now=this.d.now();
      if(!v||!Number.isFinite(now)||!guard())throw Error('health unavailable');
      this.value=v;this.expiresAt=now+30_000;return true;
    }catch{if(same(expected,this.observe())&&this.generation===generation)this.failed=true;return false;}
    finally{clearTimeout(timer);this.abort=null;this.busy=false;this.emit();}
  }
}
