import {z} from 'zod';
import type {Db,Queryable} from '../db/index.ts';
import {bad,conflict,forbidden,type AuthUser} from '../http/router.ts';
import {projectFleetOwnStock,StockHistoryError,type StockEvent,type StockScope} from '../domain/fleetOwnStock.ts';
import {lockFleetDemandMutation,type DemandMutationGuard} from './fleetDemandMutationGate.ts';
import type {InventorySnapshot} from '../domain/fleetPartsDemand.ts';

const id=z.string().uuid().transform(v=>v.toLowerCase());
const scopeSchema=z.object({organizationId:id,skuId:id}).strict();
const qty=z.number().int().min(1).max(1_000_000);
const count=z.number().int().min(0).max(1_000_000_000);
const reason=z.string().trim().min(1).max(2000);
const common={quantity:qty,reason};
const action=z.discriminatedUnion('kind',[
  z.object({...common,kind:z.literal('received'),receiptRef:id}).strict(),
  z.object({...common,kind:z.literal('reserved'),reservationId:id,vehicleId:id,demandRef:id}).strict(),
  z.object({...common,kind:z.literal('released'),reservationId:id}).strict(),
  z.object({...common,kind:z.literal('issued'),reservationId:id,issueId:id}).strict(),
  z.object({...common,kind:z.literal('returned'),issueId:id,condition:z.enum(['serviceable','quarantine'])}).strict(),
  z.object({...common,kind:z.literal('written_off'),source:z.enum(['available','quarantine'])}).strict(),
  z.object({quantity:z.literal(0),reason,kind:z.literal('counted'),countedOnHand:count,countedQuarantine:count,inventoryRef:id}).strict(),
]);
export type StockAction=z.infer<typeof action>;
const command=z.object({eventId:id,expectedVersion:z.number().int().min(0).max(10000),action}).strict();
export type StockStoredEvent={sequence:number;event_id:string;actor_id:string;at_ms:number|string;payload:unknown};
const args=(s:StockScope)=>[s.organizationId,s.skuId];
const maxEvents=10000;

// Read checks current organization membership and catalog SKU in the same
// transaction. Write checks operation-specific rights and canonical references,
// including reservation/issue vehicle ownership and source document identity.
// A read grant never implies write access. Lock ordering: organization, accounts,
// catalog and referenced business records, then stock stream. No remote calls.
export interface OwnStockAuthorization{
  read(q:Queryable,actor:AuthUser,s:StockScope):Promise<void>;
  write(q:Queryable,actor:AuthUser,s:StockScope,a:StockAction):Promise<void>;
  // Snapshot authorization must support repeatable-read read-only transactions.
  snapshot(q:Queryable,actor:AuthUser,organizationId:string,skuIds:readonly string[]):Promise<void>;
}
export function decodeFleetStockEvents(rows:StockStoredEvent[]):StockEvent[]{
  if(rows.length>maxEvents)throw conflict('stock_history_limit');
  return rows.map((r,i)=>{
    const p=action.safeParse(r.payload),at=Number(r.at_ms);
    if(!p.success||r.sequence!==i+1||!id.safeParse(r.event_id).success||
      !id.safeParse(r.actor_id).success||!Number.isSafeInteger(at)||at<0)throw conflict('stock_history_invalid');
    return {...p.data,id:r.event_id,actorId:r.actor_id,atMs:at};
  });
}
function project(s:StockScope,events:StockEvent[],now:number){
  try{return projectFleetOwnStock(s,events,now);}
  catch(e){if(e instanceof StockHistoryError)throw conflict(e.code);throw e;}
}
export class FleetOwnStockStore{
  constructor(private readonly db:Db,private readonly acl?:OwnStockAuthorization,private readonly clock:()=>number=Date.now,private readonly demandGate?:DemandMutationGuard){}
  private guard(actor:AuthUser){
    if(!this.acl||actor.status!=='active'||!id.safeParse(actor.id).success)throw forbidden();
    return this.acl;
  }
  private scope(input:unknown){
    const p=scopeSchema.safeParse(input);if(!p.success)throw bad('invalid_stock_scope');return p.data;
  }
  private events(q:Queryable,s:StockScope){
    return q.query<StockStoredEvent>(`select sequence,event_id,actor_id,at_ms,payload from fleet_own_stock_events
      where organization_id=$1 and sku_id=$2 order by sequence limit 10001`,args(s));
  }
  async read(actor:AuthUser,input:unknown){
    const acl=this.guard(actor),s=this.scope(input);
    return this.db.tx(async q=>{
      await q.query('set transaction isolation level repeatable read read only');
      await acl.read(q,actor,s);
      return {scope:s,stock:project(s,decodeFleetStockEvents(await this.events(q,s)),this.clock())};
    });
  }
  async history(actor:AuthUser,input:unknown){
    const acl=this.guard(actor);
    const parsed=scopeSchema.extend({before:z.number().int().min(1).max(10001).default(10001)}).strict().safeParse(input);
    if(!parsed.success)throw bad('invalid_stock_history_request');
    const {organizationId,skuId,before}=parsed.data,s={organizationId,skuId};
    return this.db.tx(async q=>{
      await q.query('set transaction isolation level repeatable read read only');
      await acl.read(q,actor,s);
      const events=decodeFleetStockEvents(await this.events(q,s)),stock=project(s,events,this.clock());
      const rows=events.map((event,index)=>({sequence:index+1,event})).filter(r=>r.sequence<before).reverse();
      const items=rows.slice(0,30);
      return {scope:s,version:stock.version,before,items,nextBefore:rows.length>30?items[items.length-1].sequence:null};
    });
  }
  async append(actor:AuthUser,input:unknown,raw:unknown){
    const acl=this.guard(actor),s=this.scope(input),p=command.safeParse(raw);
    if(!p.success)throw bad('invalid_stock_command');
    const cmd=p.data,params=args(s);
    return this.db.tx(async q=>{
      await lockFleetDemandMutation(q,s.organizationId);
      await acl.write(q,actor,s,cmd.action);
      // The write guard must also establish read permission under its locks:
      // successful commands return the stock projection.
      await acl.read(q,actor,s);
      await q.query('insert into fleet_own_stock_streams(organization_id,sku_id) values($1,$2) on conflict do nothing',params);
      if(!await q.one('select sku_id from fleet_own_stock_streams where organization_id=$1 and sku_id=$2 for update',params))
        throw conflict('stock_stream_missing');
      const rows=await this.events(q,s),events=decodeFleetStockEvents(rows),now=this.clock();
      const previous=rows.find(r=>r.event_id===cmd.eventId);
      if(previous){
        if(previous.actor_id!==actor.id.toLowerCase()||previous.sequence!==cmd.expectedVersion+1||
          JSON.stringify(action.parse(previous.payload))!==JSON.stringify(cmd.action))throw conflict('stock_event_id_reused');
        return {scope:s,stock:project(s,events,now),eventId:cmd.eventId,replayed:true};
      }
      if(events.length!==cmd.expectedVersion)throw conflict('stock_version_changed');
      if(events.length>=maxEvents)throw conflict('stock_history_limit');
      const next:StockEvent={...cmd.action,id:cmd.eventId,actorId:actor.id.toLowerCase(),atMs:now};
      const all=[...events,next],stock=project(s,all,now);
      if(cmd.action.kind==='reserved'){
        if(!this.demandGate)throw forbidden('Проверка потребности не подключена');
        await this.demandGate.reserve(q,actor,s,cmd.action);
      }
      if(cmd.action.kind==='issued'){
        if(!this.demandGate?.issue)throw forbidden('Проверка выдачи не подключена');
        // Pre-mutation projection: a reservation is already included in the
        // demand commitment. Issuance must not create another commitment.
        const before=project(s,events,now);
        const reservationId=cmd.action.reservationId;
        const reservation=before.reservations.find(r=>r.id===reservationId);
        if(!reservation)throw conflict('reservation_missing');
        await this.demandGate.issue(q,actor,s,cmd.action,reservation);
      }
      if(cmd.action.kind==='returned'){
        // A confirmed repair attribution and the stock mutation use the same
        // organization lock. No uncoordinated historical quantity correction.
        const link=await q.one('select issue_id from fleet_internal_repair_material_links where organization_id=$1 and sku_id=$2 and issue_id=$3',
          [...params,cmd.action.issueId]);
        if(link)throw conflict('repair_material_correction_required','Выдача уже учтена в подтверждённом ремонте. Нужна отдельная корректировка.');
      }
      await q.query(`insert into fleet_own_stock_events(organization_id,sku_id,sequence,event_id,actor_id,at_ms,payload)
        values($1,$2,$3,$4,$5,$6,$7::jsonb)`,[...params,all.length,next.id,next.actorId,next.atMs,JSON.stringify(cmd.action)]);
      return {scope:s,stock,eventId:cmd.eventId,replayed:false};
    });
  }
  // Internal adapter for FleetPartsDemandSource. Caller owns the read-only
  // repeatable-read transaction; do not start a second transaction.
  async readOwnStock(q:Queryable,actor:AuthUser,organizationId:string,skuIds:readonly string[]){
    const acl=this.guard(actor);
    const parsed=z.object({organizationId:id,skuIds:z.array(id).max(100)}).strict().safeParse({organizationId,skuIds});
    if(!parsed.success||new Set(parsed.data.skuIds).size!==parsed.data.skuIds.length)throw bad('invalid_stock_snapshot');
    const org=parsed.data.organizationId,ids=parsed.data.skuIds;
    await acl.snapshot(q,actor,org,ids);
    const now=this.clock(),balances:Extract<InventorySnapshot,{kind:'available'}>['balances'][number][]=[];
    for(const skuId of ids){
      const s={organizationId:org,skuId};
      const stock=project(s,decodeFleetStockEvents(await this.events(q,s)),now);
      if(stock.onHand!==null&&stock.reserved!==null)balances.push({skuId,onHand:stock.onHand,reserved:stock.reserved,unit:'piece'});
    }
    const inventory:InventorySnapshot={kind:'available',observedAtMs:now,balances};
    return {organizationId:org,source:'own_fleet_warehouse' as const,inventory};
  }
}
