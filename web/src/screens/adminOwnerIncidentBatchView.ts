// Standalone candidate for the existing owner-attention cabinet.
export type BatchCursor={correlationId:string;consumedAtMs:number};
export type BatchInput={limit:number;cursor:BatchCursor|null};
export type BatchGrant={actorId:string;generation:string};
const countKeys=['notified','alreadyNotified','notDue','stale','unavailable','uncertain'] as const;
type Counts=Record<typeof countKeys[number],number>;
export type BatchPage={status:'partial'|'complete_page';observed:number;counts:Counts;next:BatchCursor|null;scanExhausted:boolean};
export type BatchResponse=BatchPage|{status:'unavailable'|'uncertain'};
const obj=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
const exact=(v:Record<string,unknown>,keys:readonly string[])=>Object.keys(v).length===keys.length&&keys.every(k=>Object.prototype.hasOwnProperty.call(v,k));
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const time=(v:unknown):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=0&&v<=253402300799999;
const count=(v:unknown,limit:number):v is number=>typeof v==='number'&&Number.isInteger(v)&&v>=0&&v<=limit;
const cursor=(v:unknown):BatchCursor|null=>obj(v)&&exact(v,['correlationId','consumedAtMs'])&&
  typeof v.correlationId==='string'&&uuid.test(v.correlationId)&&time(v.consumedAtMs)?
  {correlationId:v.correlationId,consumedAtMs:v.consumedAtMs}:null;
const advances=(a:BatchCursor,b:BatchCursor)=>a.consumedAtMs>b.consumedAtMs||
  (a.consumedAtMs===b.consumedAtMs&&a.correlationId>b.correlationId);
export function incidentBatchGrant(v:unknown,actorId:string):BatchGrant|null{
  if(!obj(v)||!exact(v,['actorId','generation'])||v.actorId!==actorId||!uuid.test(actorId)||
    typeof v.generation!=='string'||!/^[A-Za-z0-9_-]{1,128}$/.test(v.generation))return null;
  return {actorId,generation:v.generation};
}
export function decodeIncidentBatch(v:unknown,input:BatchInput):BatchResponse{
  const fail=()=>{throw Error('invalid_incident_batch_response');};
  if(!Number.isInteger(input.limit)||input.limit<1||input.limit>25||
    (input.cursor!==null&&!cursor(input.cursor))||!obj(v))return fail();
  if((v.status==='unavailable'||v.status==='uncertain')&&exact(v,['status']))return {status:v.status};
  if((v.status!=='partial'&&v.status!=='complete_page')||
    !exact(v,['status','observed','counts','next','scanExhausted'])||!count(v.observed,input.limit)||
    !obj(v.counts)||!exact(v.counts,countKeys)||typeof v.scanExhausted!=='boolean')return fail();
  const c=v.counts;
  if(!countKeys.every(k=>count(c[k],input.limit)))return fail();
  const counts=Object.fromEntries(countKeys.map(k=>[k,c[k]])) as Counts;
  if(countKeys.reduce((n,k)=>n+counts[k],0)!==v.observed)return fail();
  const next=cursor(v.next);
  if(v.scanExhausted?v.next!==null:(!next||v.observed!==input.limit||
    (input.cursor!==null&&!advances(next,input.cursor))))return fail();
  const partial=!v.scanExhausted||counts.unavailable>0||counts.uncertain>0||counts.stale>0;
  if((v.status==='partial')!==partial)return fail();
  return {status:v.status,observed:v.observed,counts,next,scanExhausted:v.scanExhausted};
}

export type BatchState={status:'ready'|'busy'|'blocked'|'done';page:BatchPage|null};
type Reservation={id:string};
export type BatchDependencies={
  isCurrent:(grant:BatchGrant)=>boolean;
  // Atomic durable actor-wide reservation, across all tabs and generations.
  // Never grant when any earlier dispatch is unresolved.
  reserve:(grant:BatchGrant,input:BatchInput)=>Promise<Reservation|null>;
  // Must only resolve the exact reservation, persist the exact terminal
  // result and atomically release the actor lane. No lease-expiry release.
  settle:(reservation:Reservation,result:{status:'not_dispatched'}|BatchPage)=>Promise<boolean>;
  send:(grant:BatchGrant,input:BatchInput)=>Promise<unknown>;
};
const safeCurrent=(d:BatchDependencies,g:BatchGrant)=>{try{return d.isCurrent({...g})===true;}catch{return false;}};
const clonePage=(p:BatchPage|null):BatchPage|null=>p?{...p,counts:{...p.counts},next:p.next?{...p.next}:null}:null;

/** Root-owned, never recreated just because a panel is closed. No retry
 * method, no timer or automatic page advancement. Unknown reservations are
 * resolved only by independently authorized reconciliation outside this UI. */
export class IncidentBatchCoordinator{
  private readonly grant:BatchGrant;
  private state:BatchState={status:'ready',page:null};
  private invalid=false;
  private readonly listeners=new Set<()=>void>();
  subscribe(listener:()=>void){this.listeners.add(listener);return ()=>{this.listeners.delete(listener);};}
  private publish(state:BatchState){this.state=state;for(const listener of [...this.listeners]){try{listener();}catch{/* UI cannot alter command outcome */}}}
  constructor(grant:BatchGrant,private readonly deps:BatchDependencies){
    const checked=incidentBatchGrant(grant,grant.actorId);
    if(!checked)throw Error('invalid_incident_batch_grant');
    this.grant=checked;
  }
  matches(grant:BatchGrant){return this.grant.actorId===grant.actorId&&this.grant.generation===grant.generation;}
  snapshot():BatchState{
    if(this.invalid||!safeCurrent(this.deps,this.grant))return {status:'blocked',page:null};
    return {status:this.state.status,page:clonePage(this.state.page)};
  }
  invalidate(){if(this.invalid)return;this.invalid=true;this.publish({status:'blocked',page:null});}
  async dispatch(confirmed:boolean,limit:number):Promise<BatchState>{
    if(this.invalid||this.state.status!=='ready'||confirmed!==true||
      !Number.isInteger(limit)||limit<1||limit>25||!safeCurrent(this.deps,this.grant))return this.snapshot();
    const previous=this.state.page;
    const input:BatchInput={limit,cursor:previous?.next?{...previous.next}:null};
    const copy=():BatchInput=>({limit:input.limit,cursor:input.cursor?{...input.cursor}:null});
    this.publish({status:'busy',page:null});
    const block=()=>{this.invalidate();return this.snapshot();};
    try{
      const reservation=await this.deps.reserve({...this.grant},copy());
      if(!reservation||typeof reservation.id!=='string'||!reservation.id)return block();
      const pinned={id:reservation.id};
      if(this.invalid||!safeCurrent(this.deps,this.grant)){
        // No network command sent. Only this known pre-dispatch case can
        // clear the reservation without an observed response.
        await this.deps.settle(pinned,{status:'not_dispatched'});
        return block();
      }
      const result=decodeIncidentBatch(await this.deps.send({...this.grant},copy()),input);
      if(this.invalid||!safeCurrent(this.deps,this.grant)||
        !('counts' in result))return block();
      if(result.counts.uncertain>0)return block();
      if(await this.deps.settle(pinned,clonePage(result)!)!==true)return block();
      if(this.invalid||!safeCurrent(this.deps,this.grant))return block();
      this.publish({status:result.scanExhausted?'done':'ready',page:result});
      return this.snapshot();
    }catch{return block();}
  }
}
