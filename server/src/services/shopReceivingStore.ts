import {createHash} from 'node:crypto';
import {z} from 'zod';
import type {Db,Queryable} from '../db/index.ts';
import {bad,conflict,forbidden,notFound,type AuthUser} from '../http/router.ts';
import {sha256} from '../util.ts';
import {receivingEvent,reconcileShopReceiving,type ReceivingEvent} from '../domain/shopReceivingReconciliation.ts';
import {planSupplierReturn,supplierReturnLine,type SupplierReturnContext} from '../domain/shopSupplierReturn.ts';
import {matchStockReturnPair} from '../domain/shopStockReturnPair.ts';

const uuid=z.string().uuid().refine(s=>s===s.toLowerCase());
const key=z.string().min(1).max(128).regex(/^[A-Za-z0-9._:-]+$/);
const digest=z.string().regex(/^[0-9a-f]{64}$/);
const omit={eventId:true,orderId:true,sequence:true,actorId:true} as const;
const action=z.discriminatedUnion('kind',[
  receivingEvent.options[0].omit(omit),receivingEvent.options[1].omit(omit),receivingEvent.options[2].omit(omit),
]);
export const receivingAppendInput=z.object({
  orderId:uuid,requestId:uuid,expectedVersion:z.number().int().min(0).max(199),
  legalScope:key,authorityRevision:key,observation:action,
}).strict();
const readInput=z.object({orderId:uuid}).strict();
type Order={id:string;client_id:string;created_by:string;vehicle_id:string|null;status:string;items:unknown;created_at:Date|string};
type Operation='read'|'append';
type Grant={orderId:string;clientId:string;actorId:string;operation:Operation;legalScope:string;authorityRevision:string;permitted:true};
type AuthorityInput={orderId:string;clientId:string;createdBy:string;vehicleId:string|null;actorId:string;operation:Operation};
// Mandatory canonical authorization, not a second role registry. Provider
// checks and locks historical order-party/legal identity, current receiver
// membership and explicit operation grant in this very transaction. Never
// treat knowledge of order ID, courier code or admin role as entitlement.
export type ReceivingAuthority=(q:Queryable,input:Readonly<AuthorityInput>)=>Promise<Grant|null>;
export type ReceivingEvidence=(q:Queryable,input:Readonly<{
  orderId:string;clientId:string;actorId:string;legalScope:string;authorityRevision:string;
  event:ReceivingEvent;eventDigest:string;references:readonly string[];
}>)=>Promise<{
  orderId:string;actorId:string;legalScope:string;eventDigest:string;references:string[];
  attestationId:string;verified:true;
}|null>;
// Canonical evidence metadata only, never raw file contents. Provider must
// establish authorization for EACH reference under the supplied transaction.
// Mandatory on new supplier returns. Canonical provider must independently
// verify custody/physical handback, current allocation and operation rights,
// and serialize against every stock intake path in this same transaction.
// No external I/O or side effects. Existing stocked returns remain blocked.
export type SupplierReturnAuthority=(q:Queryable,input:Readonly<SupplierReturnContext>)=>Promise<unknown>;
export type ReceivingEvidenceChoices=(q:Queryable,input:Readonly<{
  orderId:string;clientId:string;actorId:string;legalScope:string;authorityRevision:string;version:number;
}>)=>Promise<unknown>;
const choiceInput=z.object({orderId:uuid,legalScope:key,authorityRevision:key,version:z.number().int().min(0).max(200)}).strict();
const choiceResult=choiceInput.extend({actorId:uuid,clientId:uuid,choices:z.array(z.object({
  referenceId:uuid,kind:z.enum(['photo','document']),label:z.string().min(1).max(120).refine(s=>s===s.trim()&&!/[\p{C}]/u.test(s)),
}).strict()).max(100)}).strict();
type Row={sequence:number;event_id:string;actor_id:string;legal_scope:string;authority_revision:string;
  snapshot_hash:string;request_hash:string;event_hash:string;payload:unknown;attestation_id:string};
const grantSchema=z.object({orderId:uuid,clientId:uuid,actorId:uuid,operation:z.enum(['read','append']),
  legalScope:key,authorityRevision:key,permitted:z.literal(true)}).strict();
const evidenceSchema=z.object({orderId:uuid,actorId:uuid,legalScope:key,eventDigest:digest,
  references:z.array(uuid).max(4020),attestationId:uuid,verified:z.literal(true)}).strict();
function stable(value:unknown):string{
  if(value===null||typeof value==='boolean'||typeof value==='string'||typeof value==='number')return JSON.stringify(value);
  if(Array.isArray(value))return '['+value.map(stable).join(',')+']';
  if(typeof value==='object'&&value!==null){
    const row=value as Record<string,unknown>;
    return '{'+Object.keys(row).sort().map(k=>JSON.stringify(k)+':'+stable(row[k])).join(',')+'}';
  }
  throw Error('Invalid canonical receiving value');
}
export const receivingDigest=(value:unknown)=>createHash('sha256').update(stable(value)).digest('hex');
const evidenceRefs=(e:ReceivingEvent)=>[...new Set([...e.evidenceRefs,...(e.kind==='batch'?e.lines.flatMap(x=>x.evidenceRefs):[])])].sort();
export function validateReceivingGrant(value:unknown,expected:AuthorityInput):Grant|null{
  const result=grantSchema.safeParse(value);
  if(!result.success)return null;
  const g=result.data;
  return g.orderId===expected.orderId&&g.clientId===expected.clientId&&g.actorId===expected.actorId&&g.operation===expected.operation?g:null;
}
export function validateReceivingEvidence(value:unknown,expected:{orderId:string;actorId:string;legalScope:string;eventDigest:string;references:readonly string[]}){
  const result=evidenceSchema.safeParse(value);
  if(!result.success)return null;
  const e=result.data;
  return e.orderId===expected.orderId&&e.actorId===expected.actorId&&e.legalScope===expected.legalScope&&
    e.eventDigest===expected.eventDigest&&e.references.length===expected.references.length&&
    new Set(e.references).size===e.references.length&&
    [...e.references].sort().every((r,i)=>r===expected.references[i])?e.attestationId:null;
}
const publicEvent=(e:ReceivingEvent)=>{
  const {evidenceRefs:refs,...rest}=e;
  if(e.kind==='batch'){
    const {lines,...base}=e;
    const {evidenceRefs:_,...safe}=base;
    return {...safe,evidenceCount:refs.length,lines:lines.map(({evidenceRefs,...line})=>({...line,evidenceCount:evidenceRefs.length}))};
  }
  return {...rest,evidenceCount:refs.length};
};

export class ShopReceivingStore{
  constructor(private readonly db:Db,private readonly authority:ReceivingAuthority,private readonly evidence:ReceivingEvidence,private readonly supplierReturn?:SupplierReturnAuthority,
    private readonly stockedReturnEnabled=false){}
  private async authorize(q:Queryable,actor:AuthUser|null,authorization:string|undefined,orderId:string,operation:Operation){
    if(this.db.driver!=='pg'||!actor||actor.status!=='active'||!uuid.safeParse(actor.id).success||
      typeof authorization!=='string'||!authorization.startsWith('Bearer ')||authorization.length<=7||authorization.length>519)throw forbidden();
    const account=await q.one<{id:string}>(`
      select u.id from users u join sessions s on s.user_id=u.id
      where u.id=$1 and s.token_hash=$2 and s.expires_at>clock_timestamp()
        and u.status='active' and u.deleted_at is null and u.delete_requested_at is null
        and u.admin_preview_until is null and u.phone=$3 and u.roles=$4::text[]
        and u.owner_id is not distinct from $5::uuid for update of u for share of s
    `,[actor.id,sha256(authorization.slice(7)),actor.phone,[...actor.roles],actor.owner_id]);
    if(account?.id!==actor.id)throw forbidden();
    const order=await q.one<Order>(`
      select id,client_id,created_by,vehicle_id,status,items,created_at from shop_orders
      where id=$1 for update
    `,[orderId]);
    if(!order)throw notFound('Заказ не найден');
    const expected={orderId,clientId:order.client_id,createdBy:order.created_by,
      vehicleId:order.vehicle_id,actorId:actor.id,operation};
    const grant=validateReceivingGrant(await this.authority(q,expected),expected);
    if(!grant)throw notFound('Заказ не найден');
    return {order,grant};
  }
  // Reuse the exact current session, original order and canonical receiving
  // authority in the same transaction. The caller must additionally enforce
  // independent file permissions; read/append alone cannot authorize files.
  async withAttachmentScope<T>(actor:AuthUser|null,authorization:string|undefined,input:unknown,
    operation:Operation,work:(q:Queryable,scope:Readonly<{orderId:string;clientId:string;actorId:string;legalScope:string;authorityRevision:string;version:number}>)=>Promise<T>){
    const parsed=choiceInput.safeParse(input);
    if(!parsed.success)throw bad('validation','Проверьте область вложения');
    const cmd=parsed.data;
    return this.db.tx(async q=>{
      const {order,grant}=await this.authorize(q,actor,authorization,cmd.orderId,operation);
      if(grant.legalScope!==cmd.legalScope||grant.authorityRevision!==cmd.authorityRevision)
        throw conflict('receiving_scope_changed','Полномочия изменились');
      const history=await this.history(q,order,grant);
      if(history.events.length!==cmd.version)throw conflict('stale_version','Обновите историю');
      if(operation==='append'){
        const expected={orderId:order.id,clientId:order.client_id,createdBy:order.created_by,
          vehicleId:order.vehicle_id,actorId:actor!.id,operation:'read' as const};
        const readGrant=validateReceivingGrant(await this.authority(q,expected),expected);
        if(!readGrant||readGrant.legalScope!==grant.legalScope||readGrant.authorityRevision!==grant.authorityRevision)
          throw forbidden();
        if(!['ready','shipped','done'].includes(order.status)||cmd.version>=200)
          throw conflict('receiving_order_status','Приёмка недоступна');
      }
      return work(q,{...cmd,clientId:order.client_id,actorId:actor!.id});
    });
  }
  private snapshot(o:Order){
    return {orderId:o.id,items:o.items};
  }
  private snapshotHash(o:Order){
    return receivingDigest({orderId:o.id,clientId:o.client_id,createdBy:o.created_by,vehicleId:o.vehicle_id,
      createdAt:new Date(o.created_at).toISOString(),items:o.items});
  }
  private async history(q:Queryable,order:Order,grant:Grant){
    const hash=this.snapshotHash(order);
    const rows=await q.query<Row>(`
      select sequence,event_id,actor_id,legal_scope,authority_revision,snapshot_hash,request_hash,event_hash,payload,attestation_id
      from shop_receiving_events where order_id=$1 order by sequence limit 201
    `,[order.id]);
    if(rows.length>200)throw Error('Receiving history limit exceeded');
    const events:ReceivingEvent[]=[];
    for(const row of rows){
      const parsed=receivingEvent.safeParse(row.payload);
      if(!parsed.success||row.sequence!==events.length+1||parsed.data.sequence!==row.sequence||
        parsed.data.eventId!==row.event_id||parsed.data.actorId!==row.actor_id||parsed.data.orderId!==order.id||
        row.legal_scope!==grant.legalScope||row.snapshot_hash!==hash||
        !digest.safeParse(row.request_hash).success||!uuid.safeParse(row.attestation_id).success||
        receivingDigest(parsed.data)!==row.event_hash)throw conflict('receiving_history_changed','История или область заказа изменилась');
      events.push(parsed.data);
    }
    const report=reconcileShopReceiving(this.snapshot(order),events);
    return {rows,events,report,hash};
  }
  async read(actor:AuthUser|null,authorization:string|undefined,input:unknown){
    const cmd=readInput.safeParse(input);
    if(!cmd.success)throw bad('validation','Укажите заказ');
    return this.db.tx(async q=>{
      const {order,grant}=await this.authorize(q,actor,authorization,cmd.data.orderId,'read');
      const history=await this.history(q,order,grant);
      return {orderId:order.id,legalScope:grant.legalScope,authorityRevision:grant.authorityRevision,
        version:history.events.length,report:history.report,events:history.events.map(publicEvent)};
    });
  }
  async editorOptions(actor:AuthUser|null,authorization:string|undefined,input:unknown,choices:ReceivingEvidenceChoices){
    const parsed=choiceInput.safeParse(input);
    if(!parsed.success)throw bad('validation','Проверьте область приёмки');
    const cmd=parsed.data;
    return this.db.tx(async q=>{
      const {order,grant}=await this.authorize(q,actor,authorization,cmd.orderId,'append');
      const readExpected={orderId:order.id,clientId:order.client_id,createdBy:order.created_by,
        vehicleId:order.vehicle_id,actorId:actor!.id,operation:'read' as const};
      const readGrant=validateReceivingGrant(await this.authority(q,readExpected),readExpected);
      if(!readGrant||grant.legalScope!==cmd.legalScope||grant.authorityRevision!==cmd.authorityRevision||
        readGrant.legalScope!==grant.legalScope||readGrant.authorityRevision!==grant.authorityRevision)
        throw conflict('receiving_scope_changed','Полномочия изменились');
      const history=await this.history(q,order,grant);
      if(history.events.length!==cmd.version||cmd.version>=200)throw conflict('stale_version','Обновите историю');
      if(!['ready','shipped','done'].includes(order.status))throw conflict('receiving_order_status','Приёмка недоступна');
      const expected={...cmd,actorId:actor!.id,clientId:order.client_id};
      const result=choiceResult.safeParse(await choices(q,expected));
      if(!result.success||Object.entries(expected).some(([k,v])=>result.data[k as keyof typeof expected]!==v)||
        new Set(result.data.choices.map(x=>x.referenceId)).size!==result.data.choices.length)
        throw forbidden('Вложения не подтверждены');
      return {...cmd,choices:result.data.choices};
    });
  }
  // Internal historical observation only; never proof of a paired stock
  // movement. Caller holds the canonical organization lock in the same tx.
  async inspectStockedReturn(q:Queryable,actor:AuthUser|null,authorization:string|undefined,input:unknown){
    if(!this.stockedReturnEnabled||this.db.driver!=='pg')throw forbidden();
    const p=receivingAppendInput.safeParse(input);
    if(!p.success||p.data.observation.kind!=='return')throw bad('validation');
    const cmd=p.data,{order,grant}=await this.authorize(q,actor,authorization,cmd.orderId,'read');
    if(grant.legalScope!==cmd.legalScope||grant.authorityRevision!==cmd.authorityRevision)throw forbidden();
    const history=await this.history(q,order,grant);
    const i=history.rows.findIndex(r=>r.event_id===cmd.requestId);
    const row=history.rows[i],event=history.events[i];
    if(!row||!event||event.kind!=='return'||i!==cmd.expectedVersion||
      row.actor_id!==actor!.id||row.authority_revision!==grant.authorityRevision||
      row.request_hash!==receivingDigest(cmd))return null;
    const exact=receivingEvent.parse({...cmd.observation,eventId:cmd.requestId,orderId:order.id,
      sequence:cmd.expectedVersion+1,actorId:actor!.id});
    if(receivingDigest(exact)!==row.event_hash)return null;
    const line=supplierReturnLine(history.events.slice(0,i),event);
    const original=history.rows[line.source.sequence-1];
    const observed=line.source.lines.find(x=>x.lineId===event.receiptLineId);
    if(!original||!observed||observed.decision!=='accepted'||observed.condition!=='intact')return null;
    return Object.freeze({orderId:order.id,clientId:order.client_id,actorId:actor!.id,
      legalScope:grant.legalScope,authorityRevision:grant.authorityRevision,
      receiptLineId:event.receiptLineId,sourceEventId:line.source.eventId,
      sourceEventHash:original.event_hash,sourceAttestationId:original.attestation_id,
      returnEventId:event.eventId,returnEventHash:row.event_hash,returnAttestationId:row.attestation_id,
      receivingVersion:i,observedQuantity:line.observedQuantity,requestedQuantity:event.quantity,
      priorSupplierReturns:line.priorSupplierReturns,requestHash:row.request_hash,snapshotHash:history.hash});
  }
  async append(actor:AuthUser|null,authorization:string|undefined,input:unknown){
    return this.db.tx(async q=>(await this.prepareAppend(q,actor,authorization,input,false)).commit());
  }
  // Internal only. The canonical stock host already owns the PG transaction
  // and organization lock; prepare BEFORE acquiring the SKU stream lock.
  // Never retain this capability outside that transaction. The host must
  // propagate all errors and roll back both rows; no second transaction.
  async prepareStockedReturn(q:Queryable,actor:AuthUser|null,authorization:string|undefined,input:unknown){
    if(!this.stockedReturnEnabled||this.db.driver!=='pg')throw forbidden('Складской возврат не подключён');
    const prepared=await this.prepareAppend(q,actor,authorization,input,true);
    const context=prepared.context;
    if(!context)throw conflict('supplier_return_blocked','Нет основания складского возврата');
    let consumed=false;
    return Object.freeze({context,append:async(rawCustody:unknown,scope:unknown,command:unknown,binding:unknown)=>{
      if(consumed)throw conflict('supplier_return_consumed','Подготовка уже использована');
      consumed=true;
      if(!matchStockReturnPair(context,rawCustody,scope,command,binding))
        throw conflict('supplier_return_pair_mismatch','Складское движение не соответствует возврату');
      return prepared.commit();
    }});
  }
  private async prepareAppend(q:Queryable,actor:AuthUser|null,authorization:string|undefined,input:unknown,stocked:boolean){
    const parsed=receivingAppendInput.safeParse(input);
    if(!parsed.success)throw bad('validation','Проверьте данные приёмки');
    const cmd=parsed.data;
    if(stocked&&cmd.observation.kind!=='return')throw bad('validation','Ожидается возврат поставщику');
    const requestHash=receivingDigest(cmd);
    {
      const {order,grant}=await this.authorize(q,actor,authorization,cmd.orderId,'append');
      const readExpected={orderId:order.id,clientId:order.client_id,createdBy:order.created_by,
        vehicleId:order.vehicle_id,actorId:actor!.id,operation:'read' as const};
      const readGrant=validateReceivingGrant(await this.authority(q,readExpected),readExpected);
      if(!readGrant||grant.legalScope!==cmd.legalScope||grant.authorityRevision!==cmd.authorityRevision||
        readGrant.legalScope!==grant.legalScope||readGrant.authorityRevision!==grant.authorityRevision)
        throw conflict('receiving_scope_changed','Полномочия изменились. Обновите заказ.');
      const history=await this.history(q,order,grant);
      const old=history.rows.find(r=>r.event_id===cmd.requestId);
      const response=(appliedVersion:number,events:ReceivingEvent[],report:ReturnType<typeof reconcileShopReceiving>)=>({
        orderId:order.id,legalScope:grant.legalScope,authorityRevision:grant.authorityRevision,
        appliedVersion,version:events.length,report,events:events.map(publicEvent),
      });
      if(old){
        if(old.actor_id!==actor!.id||old.authority_revision!==grant.authorityRevision||
          old.request_hash!==requestHash||old.sequence!==cmd.expectedVersion+1)
          throw conflict('request_reused','Идентификатор запроса уже использован');
        // A receiving row alone does not establish a paired stock receipt.
        if(stocked)throw conflict('supplier_return_receipt_required','Требуется сверка двух записей');
        return {context:null,commit:async()=>response(old.sequence,history.events,history.report)};
      }
      if(!['ready','shipped','done'].includes(order.status))throw conflict('receiving_order_status','Приёмка недоступна на текущем этапе заказа');
      if(history.events.length!==cmd.expectedVersion)throw conflict('stale_version','История изменилась. Обновите заказ.');
      const event=receivingEvent.parse({...cmd.observation,eventId:cmd.requestId,orderId:order.id,
        sequence:cmd.expectedVersion+1,actorId:actor!.id});
      const stamp=await q.one<{at:Date|string}>('select clock_timestamp() as at');
      const observed=Date.parse(event.observedAt),now=stamp?new Date(stamp.at).getTime():NaN;
      const created=new Date(order.created_at).getTime();
      if(!Number.isFinite(now)||!Number.isFinite(created)||observed<created||observed>now)
        throw bad('receiving_observation_time','Время наблюдения должно быть в пределах существования заказа');
      const events=[...history.events,event];
      const lineCount=events.reduce((n,e)=>n+(e.kind==='batch'?e.lines.length:0),0);
      const refCount=events.reduce((n,e)=>n+evidenceRefs(e).length,0);
      if(lineCount>2000||refCount>4000)throw conflict('receiving_history_limit','Достигнут предел истории приёмки');
      let report:ReturnType<typeof reconcileShopReceiving>;
      try{report=reconcileShopReceiving(this.snapshot(order),events);}
      catch(e){if(e instanceof Error&&e.message.startsWith('receiving:'))throw bad('receiving_conflict','Наблюдение не согласуется с историей приёмки');throw e;}
      const eventHash=receivingDigest(event),references=evidenceRefs(event);
      let returnContext:Readonly<SupplierReturnContext>|null=null;
      if(event.kind==='return'){
        const line=supplierReturnLine(history.events,event);
        const row=history.rows[line.source.sequence-1];
        const context:SupplierReturnContext={
          orderId:order.id,clientId:order.client_id,actorId:actor!.id,legalScope:grant.legalScope,
          authorityRevision:grant.authorityRevision,receiptLineId:event.receiptLineId,
          sourceEventId:line.source.eventId,sourceEventHash:row.event_hash,sourceAttestationId:row.attestation_id,
          returnEventId:event.eventId,returnEventHash:eventHash,receivingVersion:history.events.length,
          observedQuantity:line.observedQuantity,priorSupplierReturns:line.priorSupplierReturns,requestedQuantity:event.quantity,
        };
        returnContext=Object.freeze(context);
        if(!stocked){
          if(!this.supplierReturn)throw forbidden('Проверка возврата поставщику не подключена');
          const plan=planSupplierReturn(context,await this.supplierReturn(q,context));
          if(!plan.canRecordWithoutStockMovement)
            throw conflict('supplier_return_blocked','Возврат требует подтверждения наличия и отдельного складского оформления');
        }
      }
      // The provider independently attests the exact physical observation
      // and checks every reference. Merely providing UUIDs never suffices.
      const evidenceInput={orderId:order.id,clientId:order.client_id,actorId:actor!.id,
        legalScope:grant.legalScope,authorityRevision:grant.authorityRevision,event,eventDigest:eventHash,references};
      const attestationId=validateReceivingEvidence(await this.evidence(q,evidenceInput),evidenceInput);
      if(!attestationId)throw forbidden('Наблюдение или вложения не подтверждены');
      const historyDigest=stocked?receivingDigest(history.rows):null;
      return {context:returnContext,commit:async()=>{
      if(stocked){
        // Reacquire only already held account/order/authority locks. The
        // host must ensure the canonical provider uses the same lock order.
        const fresh=await this.authorize(q,actor,authorization,cmd.orderId,'append');
        const readAgain=validateReceivingGrant(await this.authority(q,readExpected),readExpected);
        if(!readAgain||fresh.grant.legalScope!==grant.legalScope||
          fresh.grant.authorityRevision!==grant.authorityRevision||
          readAgain.legalScope!==grant.legalScope||readAgain.authorityRevision!==grant.authorityRevision||
          fresh.order.status!==order.status||this.snapshotHash(fresh.order)!==history.hash)
          throw conflict('receiving_scope_changed','Полномочия или заказ изменились');
        const current=await this.history(q,fresh.order,fresh.grant);
        if(current.events.length!==cmd.expectedVersion||receivingDigest(current.rows)!==historyDigest)
          throw conflict('stale_version','История изменилась');
        if(validateReceivingEvidence(await this.evidence(q,evidenceInput),evidenceInput)!==attestationId)
          throw forbidden('Подтверждение возврата изменилось');
      }
      await q.query(`
        insert into shop_receiving_events
          (order_id,sequence,event_id,actor_id,legal_scope,authority_revision,snapshot_hash,request_hash,event_hash,payload,attestation_id${stocked?',stock_return_pair_state':''})
        values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10::jsonb,$11${stocked?",'pending'":""})
      `,[order.id,event.sequence,event.eventId,event.actorId,grant.legalScope,grant.authorityRevision,
        history.hash,requestHash,eventHash,JSON.stringify(event),attestationId]);
      return response(event.sequence,events,report);
      }};
    }
  }
}
