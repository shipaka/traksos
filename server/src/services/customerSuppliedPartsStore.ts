import { z } from 'zod';
import type { Db, Queryable } from '../db/index.ts';
import { bad, conflict, forbidden } from '../http/router.ts';
import { normalizeCustomerParts, replaceCustomerParts, reviewCustomerPart, currentCustomerPartReviews,
  type PartBinding, type Assignment, type CustomerPartsSnapshot } from '../domain/customerSuppliedParts.ts';

const id=z.string().uuid().refine(v=>v===v.toLowerCase());
const rev=z.number().int().min(0).max(500);
const ms=z.number().int().min(0).max(8_640_000_000_000_000);
const assignmentSchema=z.object({performerId:id,epoch:id}).strict();
const bindingSchema=z.object({orderId:id,clientId:id,vehicleId:id.nullable()}).strict();
const reviewSchema=z.object({partId:id,decision:z.enum(['compatible','incompatible','inspection_required']),note:z.string().max(500).nullable()}).strict();
const common={requestId:id,expectedRevision:rev,scopeEpoch:id};
const commandSchema=z.discriminatedUnion('action',[
  z.object({...common,action:z.literal('replace'),items:z.array(z.unknown()).max(50)}).strict(),
  z.object({...common,action:z.literal('review'),assignmentEpoch:id,review:reviewSchema}).strict()
]);
type Command=z.infer<typeof commandSchema>;
export type PartsActor={userId:string;sessionHash:string};
export type PartsProof={binding:PartBinding;scopeEpoch:string;actorId:string;role:'client'|'driver'|'performer';
  assignment:Assignment|null;canReplace:boolean;canReview:boolean};
export interface CustomerPartsAuthority {
  /** Live session, active order and exact actor/scope under shared canonical locks. */
  authorize(q:Queryable,actor:PartsActor,orderId:string):Promise<PartsProof|null>;
  /** Actual photo ownership/order/access proof, not syntactic IDs. Hold locks to commit. */
  photos(q:Queryable,actor:PartsActor,proof:PartsProof,ids:readonly string[],operation:'write'|'read'):Promise<boolean>;
}
const eventSchema=z.object({binding:bindingSchema,scopeEpoch:id,actorId:id,role:z.enum(['client','driver','performer']),
  assignment:assignmentSchema.nullable(),atMs:ms,command:commandSchema}).strict();
export type PartsEvent=z.infer<typeof eventSchema>;
const maxEvents=500;
const sameBinding=(a:PartBinding,b:PartBinding)=>a.orderId===b.orderId&&a.clientId===b.clientId&&a.vehicleId===b.vehicleId;
const sameAssignment=(a:Assignment|null,b:Assignment|null)=>a===null?b===null:b!==null&&a.performerId===b.performerId&&a.epoch===b.epoch;
const sameProof=(a:PartsProof,b:PartsProof)=>sameBinding(a.binding,b.binding)&&a.scopeEpoch===b.scopeEpoch&&
  a.actorId===b.actorId&&a.role===b.role&&sameAssignment(a.assignment,b.assignment)&&a.canReplace===b.canReplace&&a.canReview===b.canReview;
function normalize(raw:unknown):Command{
  const c=commandSchema.parse(raw);
  if(c.action==='replace')return {...c,items:normalizeCustomerParts(c.items)};
  // Match domain normalization, while retaining the strict command shape.
  const note=c.review.note;
  if(note!==null&&(!note.trim()||/[\u0000-\u001f\u007f]/.test(note)))throw Error('invalid_note');
  return {...c,review:{...c.review,note:note===null?null:note.trim()}};
}
function apply(e:PartsEvent,prev:CustomerPartsSnapshot|null):CustomerPartsSnapshot{
  const c=e.command;
  if(c.scopeEpoch!==e.scopeEpoch)throw Error('invalid_event_scope');
  if(c.action==='replace'){
    if(e.role==='performer'||(e.role==='client'&&e.actorId!==e.binding.clientId))throw Error('invalid_event_actor');
    return replaceCustomerParts(e.binding,prev,c.expectedRevision,c.items,e.atMs);
  }
  if(e.role!=='performer'||!prev||!e.assignment||c.assignmentEpoch!==e.assignment.epoch||e.actorId===e.binding.clientId)throw Error('invalid_event_actor');
  return reviewCustomerPart(e.binding,prev,c.expectedRevision,e.assignment,e.actorId,c.review,e.atMs);
}
/** Complete replay within the current irreversible scope. Never truncate to a positive result. */
export function replayCustomerParts(binding:PartBinding,scopeEpoch:string,rows:readonly unknown[],now:number){
  if(!bindingSchema.safeParse(binding).success||!id.safeParse(scopeEpoch).success||!ms.safeParse(now).success||rows.length>maxEvents)throw Error('invalid_history');
  let snapshot:CustomerPartsSnapshot|null=null;
  const events:PartsEvent[]=[];
  const requests=new Set<string>();
  for(const raw of rows){
    const e=eventSchema.parse(raw);
    e.command=normalize(e.command);
    if(!sameBinding(binding,e.binding)||e.scopeEpoch!==scopeEpoch||e.atMs>now||requests.has(e.command.requestId))throw Error('invalid_history');
    requests.add(e.command.requestId);
    snapshot=apply(e,snapshot);
    events.push(e);
  }
  return {snapshot,events};
}
async function clock(q:Queryable):Promise<number>{
  const r=await q.one<{ms:string}>('select floor(extract(epoch from clock_timestamp())*1000)::bigint::text as ms');
  if(!r||!/^\d+$/.test(r.ms))throw Error('missing_clock');
  return ms.parse(Number(r.ms));
}
const photoIds=(s:CustomerPartsSnapshot|null)=>[...new Set(s?.items.flatMap(p=>p.photoIds)??[])];
function permits(p:PartsProof,c:Command):boolean{
  return c.scopeEpoch===p.scopeEpoch&&(c.action==='replace'?p.canReplace&&p.role!=='performer':p.canReview&&p.role==='performer'&&p.assignment?.performerId===p.actorId&&p.assignment.epoch===c.assignmentEpoch);
}
export class CustomerSuppliedPartsStore {
  constructor(private db:Db,private authority:CustomerPartsAuthority){
    if(db.driver!=='pg'||typeof authority?.authorize!=='function'||typeof authority?.photos!=='function')throw Error('canonical PostgreSQL authority required');
  }
  private async proof(q:Queryable,a:PartsActor,orderId:string):Promise<PartsProof>{
    const p=await this.authority.authorize(q,a,orderId);
    if(!p||p.actorId!==a.userId||p.binding.orderId!==orderId||!bindingSchema.safeParse(p.binding).success||
      !id.safeParse(p.scopeEpoch).success||!['client','driver','performer'].includes(p.role)||
      (p.assignment!==null&&!assignmentSchema.safeParse(p.assignment).success)||
      (p.role==='client'&&a.userId!==p.binding.clientId)||
      (p.role==='performer'&&(a.userId===p.binding.clientId||p.assignment?.performerId!==a.userId)))throw forbidden();
    return p;
  }
  private async load(q:Queryable,p:PartsProof,now:number){
    const rows=await q.query<{revision:number;event:unknown}>(`select revision,event from customer_supplied_part_events
      where order_id=$1 and scope_epoch=$2 order by revision limit $3`,[p.binding.orderId,p.scopeEpoch,maxEvents+1]);
    if(rows.some((r,i)=>r.revision!==i+1))throw Error('invalid_history');
    return replayCustomerParts(p.binding,p.scopeEpoch,rows.map(r=>r.event),now);
  }
  private async lock(q:Queryable,a:PartsActor,orderId:string){
    if(!id.safeParse(a?.userId).success||!/^[a-f0-9]{64}$/.test(a.sessionHash)||!id.safeParse(orderId).success)throw forbidden();
    await q.query('select pg_advisory_xact_lock(hashtextextended($1, 0))',['customer-parts:'+orderId]);
  }
  async execute(a:PartsActor,orderId:string,raw:unknown){
    let c:Command;
    try{c=normalize(raw);}catch{throw bad('customer_parts_invalid');}
    return this.db.tx(async q=>{
      await this.lock(q,a,orderId);
      const p=await this.proof(q,a,orderId);
      if(!permits(p,c))throw forbidden();
      const start=await clock(q);
      const {snapshot,events}=await this.load(q,p,start);
      const prior=events.find(e=>e.command.requestId===c.requestId);
      const last=await this.proof(q,a,orderId);
      if(!sameProof(p,last)||!permits(last,c))throw forbidden();
      if(prior){
        if(prior.actorId!==a.userId||prior.role!==p.role||
           (c.action==='review'&&!sameAssignment(prior.assignment,p.assignment))||
           JSON.stringify(prior.command)!==JSON.stringify(c))throw conflict('customer_parts_request_conflict');
        return {recordedRevision:prior.command.expectedRevision+1,duplicate:true};
      }
      if(events.length>=maxEvents||c.expectedRevision!==(snapshot?.revision??0))throw conflict('customer_parts_revision_conflict');
      const at=await clock(q);
      if(at<start)throw conflict('customer_parts_clock');
      const e:PartsEvent={binding:p.binding,scopeEpoch:p.scopeEpoch,actorId:a.userId,role:p.role,assignment:p.assignment,atMs:at,command:c};
      let next:CustomerPartsSnapshot;
      try{next=apply(e,snapshot);}catch{throw bad('customer_parts_invalid_transition');}
      const photos=photoIds(next);
      if(photos.length&&!await this.authority.photos(q,a,p,photos,c.action==='replace'?'write':'read'))throw forbidden();
      if(!sameProof(p,await this.proof(q,a,orderId)))throw forbidden();
      const inserted=await q.one<{revision:number}>(`insert into customer_supplied_part_events(order_id,scope_epoch,revision,request_id,event)
        values($1,$2,$3,$4,$5::jsonb) returning revision`,[orderId,p.scopeEpoch,next.revision,c.requestId,JSON.stringify(e)]);
      if(inserted?.revision!==next.revision)throw Error('parts_insert_failed');
      return {recordedRevision:next.revision,duplicate:false};
    });
  }
  async read(a:PartsActor,orderId:string){
    return this.db.tx(async q=>{
      await this.lock(q,a,orderId);
      const p=await this.proof(q,a,orderId);
      const {snapshot}=await this.load(q,p,await clock(q));
      const photos=photoIds(snapshot);
      if(photos.length&&!await this.authority.photos(q,a,p,photos,'read'))throw forbidden();
      const last=await this.proof(q,a,orderId);
      if(!sameProof(p,last))throw forbidden();
      return {scopeEpoch:last.scopeEpoch,assignmentEpoch:last.canReview?last.assignment?.epoch??null:null,
        revision:snapshot?.revision??0,listRevision:snapshot?.listRevision??0,
        items:snapshot?.items??[],reviews:snapshot?currentCustomerPartReviews(p.binding,snapshot,last.assignment):[],
        canReplace:last.canReplace,canReview:last.canReview};
    });
  }
}
