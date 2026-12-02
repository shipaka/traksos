// Standalone candidate for the existing owner-attention cabinet.
export type BatchCursor={correlationId:string;consumedAtMs:number};
export type BatchInput={requestId:string;limit:number;cursor:BatchCursor|null};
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
  if(!uuid.test(input.requestId)||!Number.isInteger(input.limit)||input.limit<1||input.limit>25||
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


export function parseBatchInput(v:unknown):BatchInput|null{
  if(!obj(v)||!exact(v,['requestId','limit','cursor'])||typeof v.requestId!=='string'||!uuid.test(v.requestId)||
    typeof v.limit!=='number'||!Number.isInteger(v.limit)||v.limit<1||v.limit>25)return null;
  const c=cursor(v.cursor);
  if(v.cursor!==null&&!c)return null;
  return {requestId:v.requestId,limit:v.limit,cursor:c};
}
export function sameBatchInput(a:BatchInput,b:BatchInput){
  return a.requestId===b.requestId&&a.limit===b.limit&&
    (a.cursor===null?b.cursor===null:!!b.cursor&&a.cursor.correlationId===b.cursor.correlationId&&a.cursor.consumedAtMs===b.cursor.consumedAtMs);
}
export type BatchReceipt={status:'unavailable'|'unconfirmed'|'not_dispatched'}|{status:'confirmed';page:BatchPage};
export function decodeBatchReceipt(v:unknown,input:BatchInput):BatchReceipt{
  if(!parseBatchInput(input)||!obj(v))throw Error('invalid_batch_receipt');
  if((v.status==='unavailable'||v.status==='unconfirmed'||v.status==='not_dispatched')&&exact(v,['status']))return {status:v.status};
  if(v.status!=='confirmed'||!exact(v,['status','requestId','page'])||v.requestId!==input.requestId)throw Error('invalid_batch_receipt');
  const page=decodeIncidentBatch(v.page,input);
  if(!('counts' in page)||page.counts.uncertain!==0)throw Error('invalid_batch_receipt');
  return {status:'confirmed',page};
}
export type BatchState={status:'ready'|'busy'|'blocked'|'done';page:BatchPage|null};
export type BatchDependencies={
  isCurrent:(grant:BatchGrant)=>boolean;
  newRequestId:()=>string;
  canRun?:()=>boolean;
  canReceipt?:()=>boolean;
  // Atomic browser-local pending slot, keyed by actor, not generation.
  // Reserve exact request before dispatch. P independently guards server lane.
  reserve:(grant:BatchGrant,input:BatchInput)=>Promise<boolean>;
  pending:(grant:BatchGrant)=>Promise<BatchInput|null>;
  // Clear only the exact pending request after positive evidence or known
  // pre-dispatch cancellation by the original caller.
  clear:(grant:BatchGrant,input:BatchInput)=>Promise<boolean>;
  send:(grant:BatchGrant,input:BatchInput)=>Promise<unknown>;
  receipt:(grant:BatchGrant,input:BatchInput)=>Promise<unknown>;
};
const safeCurrent=(d:BatchDependencies,g:BatchGrant)=>{try{return d.isCurrent({...g})===true;}catch{return false;}};
const clonePage=(p:BatchPage|null):BatchPage|null=>p?{...p,counts:{...p.counts},next:p.next?{...p.next}:null}:null;
const copy=(i:BatchInput):BatchInput=>({requestId:i.requestId,limit:i.limit,cursor:i.cursor?{...i.cursor}:null});

/** Root-owned; no automatic recovery, dispatch retry, or pending TTL. */
export class IncidentBatchCoordinator{
  private readonly grant:BatchGrant;
  private state:BatchState={status:'ready',page:null};
  private invalid=false;
  private active=false;
  isDrained(){return !this.active;}
  private readonly listeners=new Set<()=>void>();
  subscribe(listener:()=>void){this.listeners.add(listener);return ()=>{this.listeners.delete(listener);};}
  private publish(state:BatchState){this.state=state;for(const listener of [...this.listeners]){try{listener();}catch{/* UI cannot alter command outcome */}}}
  constructor(grant:BatchGrant,private readonly deps:BatchDependencies){
    const checked=incidentBatchGrant(grant,grant.actorId);
    if(!checked)throw Error('invalid_incident_batch_grant');
    this.grant=checked;
  }
  matches(grant:BatchGrant){return this.grant.actorId===grant.actorId&&this.grant.generation===grant.generation;}
  private current(){return !this.invalid&&safeCurrent(this.deps,this.grant);}
  canRun(){try{return this.current()&&(this.deps.canRun?.()??true)===true;}catch{return false;}}
  canReceipt(){try{return this.current()&&(this.deps.canReceipt?.()??true)===true;}catch{return false;}}
  snapshot():BatchState{
    if(!this.current())return {status:'blocked',page:null};
    return {status:this.state.status,page:clonePage(this.state.page)};
  }
  invalidate(){if(this.invalid)return;this.invalid=true;this.publish({status:'blocked',page:null});}
  private block(){this.publish({status:'blocked',page:null});return this.snapshot();}
  private accept(page:BatchPage){this.publish({status:page.scanExhausted?'done':'ready',page});return this.snapshot();}
  async inspectPending():Promise<BatchState>{
    if(!this.current()||this.active||this.state.status!=='ready')return this.snapshot();
    this.active=true;this.publish({status:'busy',page:null});
    try{
      const saved=await this.deps.pending({...this.grant});
      if(!this.current()||saved!==null)return this.block();
      this.publish({status:'ready',page:null});return this.snapshot();
    }catch{return this.block();}finally{this.active=false;}
  }
  async dispatch(confirmed:boolean,limit:number):Promise<BatchState>{
    if(!this.canRun()||this.active||this.state.status!=='ready'||confirmed!==true||
      !Number.isInteger(limit)||limit<1||limit>25)return this.snapshot();
    const previous=this.state.page;
    this.active=true;
    this.publish({status:'busy',page:null});
    try{
      const input=parseBatchInput({requestId:this.deps.newRequestId(),limit,cursor:previous?.next??null});
      if(!input||await this.deps.reserve({...this.grant},copy(input))!==true)return this.block();
      if(!this.current()){
        await this.deps.clear({...this.grant},copy(input));
        return this.block();
      }
      const result=decodeIncidentBatch(await this.deps.send({...this.grant},copy(input)),input);
      if(!this.current()||!('counts' in result)||result.counts.uncertain>0)return this.block();
      if(await this.deps.clear({...this.grant},copy(input))!==true||!this.current())return this.block();
      return this.accept(result);
    }catch{return this.block();}finally{this.active=false;}
  }
  async recover():Promise<BatchState>{
    if(!this.canReceipt()||this.active||this.state.status==='busy'||this.state.status==='done')return this.snapshot();
    const previous=this.state;
    this.active=true;
    this.publish({status:'busy',page:null});
    try{
      const saved=await this.deps.pending({...this.grant});
      if(!this.current())return this.block();
      if(saved===null){this.publish(previous);return this.snapshot();}
      const input=parseBatchInput(saved);
      if(!input)return this.block();
      const result=decodeBatchReceipt(await this.deps.receipt({...this.grant},copy(input)),input);
      if(!this.current()||(result.status!=='confirmed'&&result.status!=='not_dispatched'))return this.block();
      if(await this.deps.clear({...this.grant},copy(input))!==true||!this.current())return this.block();
      if(result.status==='confirmed')return this.accept(result.page);
      // Do not guess the preceding cursor or automatically restart a cancelled scan.
      this.publish({status:'done',page:null});return this.snapshot();
    }catch{return this.block();}finally{this.active=false;}
  }
}
