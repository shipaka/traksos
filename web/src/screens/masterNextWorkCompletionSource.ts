import {sameCompletion,type CurrentCompletion} from './masterNextWorkCabinetGate.ts';
import {validConsentGrant,type ConsentGrant} from './masterNextWorkConsentView.ts';

const uuid=(x:unknown):x is string=>typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(x);
const record=(x:unknown):Record<string,unknown>|null=>x!==null&&typeof x==='object'&&!Array.isArray(x)?x as Record<string,unknown>:null;
const clock=(x:number)=>Number.isFinite(x)&&x>=0;
export interface CompletionSourceDeps{
  /** Must be bound to the exact current authenticated root and selected order,
   * not to a cached archive entry. False on route/session/role changes. */
  live:(grant:ConsentGrant,selectedOrderId:string)=>boolean;
  /** Adapter: canonical authenticated GET /api/orders/:id, no cached fallback. */
  readOrder:(selectedOrderId:string)=>Promise<unknown>;
  wall:()=>number;mono:()=>number;
}
function confirmedDetail(raw:unknown,id:string,actor:string,wall:number):boolean{
  const r=record(raw),p=record(r?.performer);
  if(!r||r.id!==id||r.you!=='performer'||r.status!=='completed'||p?.id!==actor||
    typeof r.completedAt!=='string')return false;
  const completed=Date.parse(r.completedAt);
  if(!clock(completed)||completed>wall)return false;
  // Unknown closure state is not evidence that the order was settled.
  if(r.unilateralClosure===null)return true;
  return record(r.unilateralClosure)?.status==='accepted';
}
/** A short-lived local observation, not an authorization grant. The existing
 * hint endpoint must still enforce all live completion and eligibility checks. */
export class MasterNextWorkCompletionSource{
  private generation=0;
  private active:{grant:ConsentGrant;completion:CurrentCompletion;wall:number;mono:number}|null=null;
  constructor(private readonly d:CompletionSourceDeps,private readonly maxAgeMs:number){}
  invalidate(){this.generation++;this.active=null;}
  private live(g:ConsentGrant,id:string):boolean{
    try{return validConsentGrant(g)&&this.d.live(g,id)===true;}catch{return false;}
  }
  isCurrent(c:CurrentCompletion):boolean{
    const a=this.active;
    if(!a||!sameCompletion(a.completion,c))return false;
    if(!this.live(a.grant,c.completedOrderId)){this.invalidate();return false;}
    try{
      const w=this.d.wall(),m=this.d.mono();
      if(clock(w)&&clock(m)&&w>=a.wall&&m>=a.mono&&w-a.wall<this.maxAgeMs&&m-a.mono<this.maxAgeMs)return true;
    }catch{/* fail closed */}
    this.invalidate();return false;
  }
  /** Explicit fresh read for an already selected order. No polling, history
   * scan, automatic selection, or retained raw order/vehicle/client data. */
  async refresh(g:ConsentGrant,id:string):Promise<CurrentCompletion|null>{
    this.invalidate();
    const generation=this.generation;
    if(!uuid(id)||!validConsentGrant(g)||!Number.isSafeInteger(generation)||
       !Number.isSafeInteger(this.maxAgeMs)||this.maxAgeMs<1||this.maxAgeMs>30000)return null;
    const grant=Object.freeze({...g});
    const still=()=>generation===this.generation&&this.live(grant,id);
    try{
      if(!still())return null;
      const w0=this.d.wall(),m0=this.d.mono();
      if(!clock(w0)||!clock(m0))return null;
      const data=await this.d.readOrder(id);
      const w=this.d.wall(),m=this.d.mono();
      if(!still()||!clock(w)||!clock(m)||w<w0||m<m0||w-w0>=this.maxAgeMs||
         m-m0>=this.maxAgeMs||!confirmedDetail(data,id,grant.actorId,w))return null;
      const completion:CurrentCompletion=Object.freeze({completedOrderId:id,performerId:grant.actorId,status:'completed',generation});
      // Count the read duration against the lease as well.
      this.active={grant,completion,wall:w0,mono:m0};
      if(!this.isCurrent(completion)){if(generation===this.generation)this.invalidate();return null;}
      return {...completion};
    }catch{if(generation===this.generation)this.invalidate();return null;}
  }
}
