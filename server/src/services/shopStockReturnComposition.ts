import {z} from 'zod';
import type {Db,Queryable} from '../db/index.ts';
import {bad,conflict,forbidden,type AuthUser} from '../http/router.ts';
import {receivingAppendInput, type ShopReceivingStore} from './shopReceivingStore.ts';
import {sealStockReturnPair} from './shopStockReturnCommitment.ts';
import type {SupplierReturnContext} from '../domain/shopSupplierReturn.ts';

const id=z.string().uuid().refine(v=>v===v.toLowerCase());
const n=z.number().int().min(0).max(Number.MAX_SAFE_INTEGER);
const qty=z.number().int().min(1).max(9999);
const scopeSchema=z.object({organizationId:id,skuId:id}).strict();
const actionSchema=z.object({kind:z.literal('supplier_returned'),stockReceiptEventId:id,returnRef:id,
  quantity:qty,reason:z.string().min(1).max(2000).refine(v=>v===v.trim())}).strict();
const commandSchema=z.object({eventId:id,expectedVersion:z.number().int().min(1).max(9999),action:actionSchema}).strict();
export const stockReturnPairInput=z.object({scope:scopeSchema,stock:commandSchema,receiving:receivingAppendInput}).strict();
const projection=scopeSchema.extend({version:n,initialized:z.literal(true),onHand:n,reserved:n,quarantine:n,available:n}).strip();
const source=z.object({kind:z.literal('received'),receiptRef:id,quantity:qty,reason:z.string().min(1).max(2000)}).strict();
const custodyTotals=z.object({stockReceiptRef:id,stockOnHand:n,stockReserved:n,stockQuarantine:n,stockVersion:n});
type Scope=z.infer<typeof scopeSchema>;
type Action=z.infer<typeof actionSchema>;
type Command=z.infer<typeof commandSchema>;
type Stock=z.infer<typeof projection>;
type Prepared=Awaited<ReturnType<ShopReceivingStore['prepareStockedReturn']>>;
type Input=z.infer<typeof stockReturnPairInput>;
type Receipt={orderId:string;receivingEventId:string;receivingVersion:number;stockEventId:string;stockVersion:number};
const sameScope=(raw:unknown,s:Scope)=>{const p=scopeSchema.safeParse(raw);return p.success&&p.data.organizationId===s.organizationId&&p.data.skuId===s.skuId;};
const sameAction=(raw:unknown,a:Action)=>{const p=actionSchema.safeParse(raw);return p.success&&Object.entries(a).every(([k,v])=>p.data[k as keyof Action]===v);};
const sameCommand=(raw:{eventId:unknown;expectedVersion:unknown;action:unknown},c:Command)=>
  raw.eventId===c.eventId&&raw.expectedVersion===c.expectedVersion&&sameAction(raw.action,c.action);

// Structural signatures of the existing FleetOwnStockStore hooks at
// 5fbc5c0b. The combined branch must supply that real store, not a second
// stock writer. No transaction or raw DB outside this adapter is allowed.
export interface ReturnStockAcl{
  write(q:Queryable,a:AuthUser,s:Scope,action:unknown):Promise<void>;
  read(q:Queryable,a:AuthUser,s:Scope):Promise<void>;
  snapshot(q:Queryable,a:AuthUser,organizationId:string,skuIds:readonly string[]):Promise<void>;
}
export interface ReturnStockGuard{
  reconcile(q:Queryable,a:AuthUser,s:Scope,input:Readonly<{eventId:string;expectedVersion:number;
    action:Action;mode:'append'|'replay';stock:unknown}>):Promise<unknown>;
}
export interface ReturnStockHost{
  append(db:Db,acl:ReturnStockAcl,guard:ReturnStockGuard,actor:AuthUser,s:Scope,command:Command):Promise<unknown>;
}
export interface ReturnSourceAuthority{
  // Lock the canonical globally unique physical line/allocation and returnRef
  // before the SKU stream lock. All competing entry points must share it.
  lock(q:Queryable,actor:AuthUser,context:Readonly<SupplierReturnContext>,scope:Scope,command:Command):Promise<boolean>;
  // Independently verify exact physical handback, legal/session scope, source
  // allocation and reason under held locks, not from caller-provided fields.
  proof(q:Queryable,actor:AuthUser,context:Readonly<SupplierReturnContext>,scope:Scope,command:Command,
    stock:Readonly<Stock>):Promise<{custody:unknown;binding:unknown}|null>;
}
type Attempt={q:Queryable;prepared?:Prepared;read:boolean;entered:boolean;before?:Stock;receipt?:Receipt};
const deny=()=>{throw forbidden('Складской возврат не подтверждён');};
function assertStock(raw:unknown,s:Scope,version:number):Stock{
  const p=projection.safeParse(raw);
  if(!p.success||p.data.organizationId!==s.organizationId||p.data.skuId!==s.skuId||
    p.data.version!==version||p.data.reserved>p.data.onHand||p.data.available!==p.data.onHand-p.data.reserved)
    throw conflict('supplier_return_stock_mismatch');
  return p.data;
}
function confirmResult(raw:unknown,input:Input,attempt:Attempt):Receipt{
  const p=z.object({scope:scopeSchema,eventId:id,replayed:z.literal(false),stock:z.unknown()}).strict().safeParse(raw);
  const old=attempt.before,receipt=attempt.receipt;
  if(!p.success||!old||!receipt||!attempt.read||!attempt.entered||
    !sameScope(p.data.scope,input.scope)||p.data.eventId!==input.stock.eventId)
    throw conflict('supplier_return_pair_incomplete');
  const next=assertStock(p.data.stock,input.scope,input.stock.expectedVersion+1);
  if(next.onHand!==old.onHand-input.stock.action.quantity||next.reserved!==old.reserved||
    next.quarantine!==old.quarantine)throw conflict('supplier_return_stock_mismatch');
  return receipt;
}

export class ShopStockReturnComposition{
  constructor(private readonly db:Db,private readonly receiving:Pick<ShopReceivingStore,'prepareStockedReturn'|'inspectStockedReturn'>,
    private readonly acl:ReturnStockAcl,private readonly authority:ReturnSourceAuthority,
    private readonly host:ReturnStockHost,private readonly enabled=false){}
  async append(actor:AuthUser,authorization:string|undefined,raw:unknown):Promise<Receipt>{
    if(!this.enabled||this.db.driver!=='pg'||actor.status!=='active'||!id.safeParse(actor.id).success)deny();
    const p=stockReturnPairInput.safeParse(raw);
    if(!p.success||p.data.receiving.observation.kind!=='return'||
      p.data.receiving.observation.quantity!==p.data.stock.action.quantity)throw bad('invalid_supplier_return_pair');
    const input=p.data,s=input.scope,c=input.stock;
    // The host is trusted server code; expose only a single transaction,
    // with an in-transaction completion check and fresh state on DB retry.
    let active:Attempt|undefined,started=false;
    const committed:{receipt?:Receipt}={};
    const get=(q:Queryable,a:AuthUser,rawScope:unknown):Attempt=>{
      if(!active||active.q!==q||a!==actor||!sameScope(rawScope,s))return deny();
      return active;
    };
    const db:Db={driver:'pg',query:async()=>deny(),one:async()=>deny(),exec:async()=>deny(),close:async()=>deny(),
      tx:async<T>(work:(q:Queryable)=>Promise<T>):Promise<T>=>{
        if(started)return deny();
        started=true;
        const result=await this.db.tx(async q=>{
          const attempt:Attempt={q,read:false,entered:false};active=attempt;
          try{
            const value=await work(q);
            // Throw BEFORE the real Db.tx commits if the canonical guard
            // was skipped or either acknowledgement disagrees.
            const receipt=confirmResult(value,input,attempt);
            const observed=await this.receiving.inspectStockedReturn(q,actor,authorization,input.receiving);
            const context=attempt.prepared?.context;
            if(!observed||!context||Object.entries(context).some(([k,v])=>observed[k as keyof typeof context]!==v))
              throw conflict('supplier_return_pair_incomplete');
            await sealStockReturnPair(q,input,observed);
            return {value,receipt};
          }finally{active=undefined;}
        });
        committed.receipt=result.receipt;return result.value;
      }};
    const acl:ReturnStockAcl={
      write:async(q,a,ss,action)=>{
        const state=get(q,a,ss);
        if(state.prepared||!sameAction(action,c.action))return deny();
        await this.acl.write(q,a,ss,action);
        const prepared=await this.receiving.prepareStockedReturn(q,a,authorization,input.receiving);
        if(prepared.context.actorId!==actor.id||prepared.context.orderId!==input.receiving.orderId||
          prepared.context.returnEventId!==input.receiving.requestId||
          prepared.context.receivingVersion!==input.receiving.expectedVersion||
          prepared.context.requestedQuantity!==c.action.quantity)return deny();
        if(await this.authority.lock(q,a,prepared.context,s,c)!==true)return deny();
        state.prepared=prepared;
      },
      read:async(q,a,ss)=>{
        const state=get(q,a,ss);
        if(!state.prepared||state.read)return deny();
        await this.acl.read(q,a,ss);state.read=true;
      },
      snapshot:async()=>deny(),
    };
    const guard:ReturnStockGuard={reconcile:async(q,a,ss,request)=>{
      const state=get(q,a,ss),prepared=state.prepared;
      if(!prepared||!state.read||state.entered||request.mode!=='append'||!sameCommand(request,c))return deny();
      state.entered=true;
      const before=assertStock(request.stock,s,c.expectedVersion);
      if(before.available<c.action.quantity)throw conflict('supplier_return_stock_mismatch');
      const proof=await this.authority.proof(q,a,prepared.context,s,c,before);
      const totals=custodyTotals.safeParse(proof?.custody);
      if(!proof||!totals.success||totals.data.stockVersion!==before.version||
        totals.data.stockOnHand!==before.onHand||totals.data.stockReserved!==before.reserved||
        totals.data.stockQuarantine!==before.quarantine)return deny();
      const row=await q.one<{event_id:string;payload:unknown}>(`select event_id,payload from fleet_own_stock_events
        where organization_id=$1 and sku_id=$2 and event_id=$3 for share`,[s.organizationId,s.skuId,c.action.stockReceiptEventId]);
      const received=source.safeParse(row?.payload);
      if(row?.event_id!==c.action.stockReceiptEventId||!received.success||
        received.data.receiptRef!==totals.data.stockReceiptRef||
        received.data.quantity!==prepared.context.observedQuantity)return deny();
      const receiving=await prepared.append(proof.custody,s,c,proof.binding);
      if(receiving.orderId!==prepared.context.orderId||receiving.appliedVersion!==prepared.context.receivingVersion+1||
        receiving.version!==receiving.appliedVersion)throw conflict('supplier_return_pair_incomplete');
      state.before=before;state.receipt={orderId:receiving.orderId,receivingEventId:prepared.context.returnEventId,
        receivingVersion:receiving.appliedVersion,stockEventId:c.eventId,stockVersion:c.expectedVersion+1};
      return {...s,actorId:a.id,eventId:c.eventId,expectedVersion:c.expectedVersion,
        stockReceiptEventId:c.action.stockReceiptEventId,returnRef:c.action.returnRef,
        quantity:c.action.quantity,mode:'append',verified:true};
    }};
    await this.host.append(db,acl,guard,actor,s,c);
    if(!committed.receipt)throw conflict('supplier_return_pair_incomplete');
    return committed.receipt;
  }
}
