import {z} from 'zod';
import type {Db,Queryable} from '../db/index.ts';
import {bad,forbidden,type AuthUser} from '../http/router.ts';
import {receivingDigest,type ShopReceivingStore} from './shopReceivingStore.ts';
import {stockReturnPairInput} from './shopStockReturnComposition.ts';

type Input=z.infer<typeof stockReturnPairInput>;
type Observation=NonNullable<Awaited<ReturnType<ShopReceivingStore['inspectStockedReturn']>>>;
const id=z.string().uuid().refine(v=>v===v.toLowerCase());
const hash=z.string().regex(/^[0-9a-f]{64}$/);
const revision=z.string().regex(/^[A-Za-z0-9._:-]{1,128}$/);
const source=z.object({kind:z.literal('received'),receiptRef:id,
  quantity:z.number().int().min(1).max(9999),reason:z.string().min(1).max(2000)}).strict();
const rowSchema=z.object({sequence:z.number().int().min(1).max(10000),event_id:id,actor_id:id,
  at_ms:z.string().regex(/^(0|[1-9][0-9]{0,15})$/).refine(v=>Number.isSafeInteger(Number(v))),payload:z.unknown()}).strict();
const disclosure=z.object({actorId:id,requestDigest:hash,generation:revision,permitted:z.literal(true)}).strict();
const confirmation=disclosure.extend({pairDigest:hash,commitmentId:id}).strict();
type Disclosure=z.infer<typeof disclosure>;
type Result={status:'unresolved'}|{status:'confirmed';orderId:string;receivingEventId:string;receivingVersion:number;stockEventId:string;stockVersion:number};

// Trusted, independently implemented read authorization and immutable original
// pair commitment. It must not synthesize the commitment from the current
// lookup, matching quantities, or caller-provided IDs. No writes/network I/O.
export interface HistoricalReturnAuthority{
  authorize(q:Queryable,actor:AuthUser,authorization:string|undefined,input:Readonly<Input>,
    observation:Readonly<Observation>):Promise<unknown>;
  confirm(q:Queryable,actor:AuthUser,input:Readonly<Input>,observation:Readonly<Observation>,
    grant:Readonly<Disclosure>,pairDigest:string):Promise<unknown>;
}
function exactGrant(raw:unknown,actorId:string,requestDigest:string){
  const g=disclosure.safeParse(raw);
  return g.success&&g.data.actorId===actorId&&g.data.requestDigest===requestDigest?g.data:null;
}
async function inspectStock(q:Queryable,input:Input,actorId:string,observation:Observation){
  const s=input.scope,c=input.stock;
  const rows=await q.query(`select sequence,event_id,actor_id,at_ms::text as at_ms,payload
    from fleet_own_stock_events where organization_id=$1 and sku_id=$2 and event_id in ($3,$4)
    order by sequence limit 3 for share`,[s.organizationId,s.skuId,c.action.stockReceiptEventId,c.eventId]);
  const p=z.array(rowSchema).length(2).safeParse(rows);
  if(!p.success)return null;
  const [original,returned]=p.data;
  const received=source.safeParse(original.payload);
  if(!received.success||original.event_id!==c.action.stockReceiptEventId||
    returned.event_id!==c.eventId||returned.actor_id!==actorId||returned.sequence!==c.expectedVersion+1||
    original.sequence>=returned.sequence||Number(original.at_ms)>Number(returned.at_ms)||
    received.data.quantity!==observation.observedQuantity||
    receivingDigest(returned.payload)!==receivingDigest(c.action))return null;
  // Canonical source authority must have serialized this reference across all
  // writers. The query detects inconsistent duplicates but is not a lock.
  const refs=await q.query<{organization_id:string;sku_id:string;event_id:string}>(`
    select organization_id,sku_id,event_id from fleet_own_stock_events
    where payload->>'kind'='supplier_returned' and payload->>'returnRef'=$1 limit 2`,[c.action.returnRef]);
  if(refs.length!==1||refs[0].organization_id!==s.organizationId||
    refs[0].sku_id!==s.skuId||refs[0].event_id!==c.eventId)return null;
  return {original,returned};
}
export class ShopStockReturnReceipt{
  constructor(private readonly db:Db,private readonly receiving:Pick<ShopReceivingStore,'inspectStockedReturn'>,
    private readonly authority:HistoricalReturnAuthority,private readonly enabled=false){}
  async inspect(actor:AuthUser,authorization:string|undefined,raw:unknown):Promise<Result>{
    if(!this.enabled||this.db.driver!=='pg'||actor.status!=='active'||!id.safeParse(actor.id).success)throw forbidden();
    const p=stockReturnPairInput.safeParse(raw);
    if(!p.success||p.data.receiving.observation.kind!=='return'||
      p.data.receiving.observation.quantity!==p.data.stock.action.quantity)throw bad('invalid_supplier_return_pair');
    const input=p.data,requestDigest=receivingDigest(input),s=input.scope,c=input.stock;
    const unresolved:Result={status:'unresolved'};
    return this.db.tx(async q=>{
      // Same first organization lock and isolation as fleetDemandMutationGate.
      // No domain writes. Providers must follow canonical lock order.
      await q.query('set transaction isolation level read committed');
      if(!await q.one('select id from fleet_organizations where id=$1 for update',[s.organizationId]))return unresolved;
      const observed=await this.receiving.inspectStockedReturn(q,actor,authorization,input.receiving);
      if(!observed||observed.actorId!==actor.id||observed.orderId!==input.receiving.orderId||
        observed.returnEventId!==input.receiving.requestId||observed.receivingVersion!==input.receiving.expectedVersion||
        observed.requestHash!==receivingDigest(input.receiving)||observed.requestedQuantity!==c.action.quantity)return unresolved;
      const grant=exactGrant(await this.authority.authorize(q,actor,authorization,input,observed),actor.id,requestDigest);
      if(!grant)return unresolved;
      const stock=await inspectStock(q,input,actor.id,observed);
      if(!stock)return unresolved;
      const pairDigest=receivingDigest({format:'shop-stock-return-pair-v1',requestDigest,observed,stock});
      const proof=confirmation.safeParse(await this.authority.confirm(q,actor,input,observed,grant,pairDigest));
      if(!proof.success||proof.data.actorId!==actor.id||proof.data.requestDigest!==requestDigest||
        proof.data.generation!==grant.generation||proof.data.pairDigest!==pairDigest)return unresolved;
      const latest=await this.receiving.inspectStockedReturn(q,actor,authorization,input.receiving);
      if(!latest||receivingDigest(latest)!==receivingDigest(observed))return unresolved;
      const finalGrant=exactGrant(await this.authority.authorize(q,actor,authorization,input,latest),actor.id,requestDigest);
      if(!finalGrant||finalGrant.generation!==grant.generation)return unresolved;
      const finalStock=await inspectStock(q,input,actor.id,latest);
      if(!finalStock||receivingDigest(finalStock)!==receivingDigest(stock))return unresolved;
      const finalProof=confirmation.safeParse(await this.authority.confirm(q,actor,input,latest,finalGrant,pairDigest));
      if(!finalProof.success||receivingDigest(finalProof.data)!==receivingDigest(proof.data))return unresolved;
      return {status:'confirmed',orderId:observed.orderId,receivingEventId:observed.returnEventId,
        receivingVersion:observed.receivingVersion+1,stockEventId:c.eventId,stockVersion:c.expectedVersion+1};
    });
  }
}
