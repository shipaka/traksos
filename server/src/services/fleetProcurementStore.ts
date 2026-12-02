import {z} from 'zod';
import type {Db,Queryable} from '../db/index.ts';
import {bad,conflict,forbidden,notFound,type AuthUser} from '../http/router.ts';
import {lockFleetDemandMutation,type DemandMutationGuard} from './fleetDemandMutationGate.ts';
import {projectFleetProcurement,ProcurementError,type ProcurementEvent,type ProcurementScope} from '../domain/fleetProcurement.ts';
const id=z.string().uuid().transform(v=>v.toLowerCase());
const note=z.string().trim().min(1).max(2000);
const amount=z.number().int().safe().nonnegative();
const qty=z.number().int().min(1).max(1000000);
const line=z.object({lineId:id,skuId:id,quantity:qty,unitPriceKopecks:amount.positive(),demandRef:id}).strict();
const lines=z.array(line).min(1).max(100);
const scopeSchema=z.object({organizationId:id,requestId:id}).strict();
// Approval limit is NOT accepted from the client. It is returned by the
// budget/authorization adapter under the same transaction.
const action=z.discriminatedUnion('kind',[
  z.object({kind:z.literal('drafted'),lines,reason:note}).strict(),
  z.object({kind:z.literal('revised'),lines,reason:note}).strict(),
  z.object({kind:z.literal('submitted')}).strict(),
  z.object({kind:z.literal('approved'),basis:note}).strict(),
  z.object({kind:z.literal('rejected'),reason:note}).strict(),
  z.object({kind:z.literal('cancelled'),reason:note}).strict(),
  z.object({kind:z.literal('receipt_linked'),lineId:id,stockEventId:id,quantity:qty}).strict(),
  z.object({kind:z.literal('closed_short'),reason:note}).strict(),
]);
export type ProcurementAction=z.infer<typeof action>;
const command=z.object({eventId:id,expectedVersion:z.number().int().min(0).max(1000),action}).strict();
const approval=z.object({kind:z.literal('approved'),basis:note,limitKopecks:amount,approvedTotalKopecks:amount}).strict();
const payload=z.union([approval,action.refine(a=>a.kind!=='approved')]);
export type ProcurementStoredEvent={sequence:number;event_id:string;actor_id:string;at_ms:number|string;payload:unknown};
type Projection=ReturnType<typeof projectFleetProcurement>;
export interface ProcurementAuthorization{
  read(q:Queryable,actor:AuthUser,s:ProcurementScope):Promise<void>;
  // Must acquire org/actor/other canonical authorization locks before stream.
  write(q:Queryable,actor:AuthUser,s:ProcurementScope,a:ProcurementAction):Promise<void>;
  // Check real demand refs, SKU, quantity/price provenance, rights and current
  // budget across other requests. No client-supplied limit. Serialize aggregate
  // budget commitments with approval; no payment or bank interaction here.
  approve(q:Queryable,actor:AuthUser,s:ProcurementScope,request:Projection):Promise<{limitKopecks:number}>;
  // Confirm a previously committed 'received' event in P5-10, exact org,
  // SKU and quantity. Never create or reapply the inventory movement.
  receipt(q:Queryable,actor:AuthUser,s:ProcurementScope,request:Projection,a:Extract<ProcurementAction,{kind:'receipt_linked'}>):Promise<void>;
}
const args=(s:ProcurementScope)=>[s.organizationId,s.requestId];
export function decodeFleetProcurementEvents(rows:ProcurementStoredEvent[]):ProcurementEvent[]{
  if(rows.length>1000)throw conflict('purchase_history_limit');
  return rows.map((r,i)=>{
    const p=payload.safeParse(r.payload),at=Number(r.at_ms);
    if(!p.success||r.sequence!==i+1||!id.safeParse(r.actor_id).success||!id.safeParse(r.event_id).success||
      !Number.isSafeInteger(at)||at<0)throw conflict('purchase_history_invalid');
    return {...p.data,id:r.event_id,actorId:r.actor_id,atMs:at} as ProcurementEvent;
  });
}
function project(s:ProcurementScope,e:ProcurementEvent[],now:number){
  try{return projectFleetProcurement(s,e,now);}
  catch(err){if(err instanceof ProcurementError)throw conflict(err.code);throw err;}
}
function originalAction(e:ProcurementEvent){
  const {id:_id,actorId:_actor,atMs:_at,...rest}=e;
  return e.kind==='approved'?{kind:e.kind,basis:e.basis}:rest;
}
export class FleetProcurementStore{
  constructor(private readonly db:Db,private readonly acl?:ProcurementAuthorization,private readonly clock:()=>number=Date.now,private readonly demandGate?:DemandMutationGuard){}
  private guard(actor:AuthUser,input:unknown){
    if(!this.acl||actor.status!=='active'||!id.safeParse(actor.id).success)throw forbidden();
    const p=scopeSchema.safeParse(input);if(!p.success)throw bad('invalid_purchase_scope');
    return {acl:this.acl,s:p.data};
  }
  private events(q:Queryable,s:ProcurementScope){
    return q.query<ProcurementStoredEvent>(`select sequence,event_id,actor_id,at_ms,payload from fleet_procurement_events
      where organization_id=$1 and request_id=$2 order by sequence limit 1001`,args(s));
  }
  async read(actor:AuthUser,input:unknown){
    const {acl,s}=this.guard(actor,input);
    return this.db.tx(async q=>{
      await acl.read(q,actor,s);
      if(!await q.one('select request_id from fleet_procurement_requests where organization_id=$1 and request_id=$2 for share',args(s)))throw notFound();
      return {scope:s,request:project(s,decodeFleetProcurementEvents(await this.events(q,s)),this.clock())};
    });
  }
  async append(actor:AuthUser,input:unknown,raw:unknown){
    const {acl,s}=this.guard(actor,input),p=command.safeParse(raw);
    if(!p.success)throw bad('invalid_purchase_command');
    const c=p.data,params=args(s);
    return this.db.tx(async q=>{
      await lockFleetDemandMutation(q,s.organizationId);
      await acl.write(q,actor,s,c.action);await acl.read(q,actor,s);
      const exists=await q.one('select request_id from fleet_procurement_requests where organization_id=$1 and request_id=$2 for update',params);
      if(!exists&&!(c.action.kind==='drafted'&&c.expectedVersion===0))throw notFound();
      // The common organization lock serializes creation. Do not insert an
      // empty stream before the demand gate scans ALL procurement histories.
      const events=exists?decodeFleetProcurementEvents(await this.events(q,s)):[],now=this.clock(),index=events.findIndex(e=>e.id===c.eventId);
      if(exists&&!events.length)throw conflict('purchase_history_invalid');
      if(index>=0){
        const prev=events[index];
        if(prev.actorId!==actor.id.toLowerCase()||index!==c.expectedVersion||
          JSON.stringify(action.parse(originalAction(prev)))!==JSON.stringify(c.action))throw conflict('purchase_event_id_reused');
        return {scope:s,request:project(s,events,now),eventId:c.eventId,replayed:true};
      }
      if(events.length!==c.expectedVersion)throw conflict('purchase_version_changed');
      if(events.length>=1000)throw conflict('purchase_history_limit');
      const base={id:c.eventId,actorId:actor.id.toLowerCase(),atMs:now};
      const previous=events.length?project(s,events,now):null;
      if(['drafted','revised','submitted','approved'].includes(c.action.kind)){
        if(!this.demandGate)throw forbidden('Проверка потребности не подключена');
        const lines=c.action.kind==='drafted'||c.action.kind==='revised'?c.action.lines:previous?.lines;
        if(!lines)throw conflict('purchase_history_invalid');
        await this.demandGate.purchase(q,actor,s,previous,lines);
      }
      let next:ProcurementEvent;
      if(c.action.kind==='approved'){
        const current=project(s,events,now);
        // Reject invalid state/self-approval before budget adapter.
        project(s,[...events,{...base,...c.action,limitKopecks:current.totalKopecks,approvedTotalKopecks:current.totalKopecks}],now);
        const limit=await acl.approve(q,actor,s,current);
        next={...base,...c.action,limitKopecks:limit.limitKopecks,approvedTotalKopecks:current.totalKopecks};
      }else next={...base,...c.action};
      const all=[...events,next],request=project(s,all,now);
      if(c.action.kind==='receipt_linked'){
        const receiptAction=c.action;
        await acl.receipt(q,actor,s,project(s,events,now),receiptAction);
        const item=request.lines.find(l=>l.lineId===receiptAction.lineId);
        if(!item)throw conflict('purchase_history_invalid');
        // Same first organization lock as stock append: a returned receipt
        // cannot later be attributed as a full incoming procurement line.
        if(await q.one(`select event_id from fleet_own_stock_events
          where organization_id=$1 and sku_id=$2 and payload->>'kind'='supplier_returned'
          and payload->>'stockReceiptEventId'=$3 limit 1`,[s.organizationId,item.skuId,receiptAction.stockEventId]))
          throw conflict('purchase_receipt_supplier_returned','Приход содержит возврат поставщику; требуется разбирательство');
        // A stock receipt movement can be attributed to only one purchase
        // line in this organization, including across requests.
        if(!await q.one(`insert into fleet_procurement_receipt_links(organization_id,sku_id,stock_event_id,request_id,line_id)
          values($1,$2,$3,$4,$5) on conflict do nothing returning stock_event_id`,
          [s.organizationId,item.skuId,c.action.stockEventId,s.requestId,item.lineId]))throw conflict('purchase_receipt_already_linked');
      }
      if(!exists)await q.query('insert into fleet_procurement_requests(organization_id,request_id) values($1,$2)',params);
      const {id:_id,actorId:_actor,atMs:_at,...body}=next;
      await q.query(`insert into fleet_procurement_events(organization_id,request_id,sequence,event_id,actor_id,at_ms,payload)
        values($1,$2,$3,$4,$5,$6,$7::jsonb)`,[...params,all.length,next.id,next.actorId,next.atMs,JSON.stringify(body)]);
      return {scope:s,request,eventId:c.eventId,replayed:false};
    });
  }
}
