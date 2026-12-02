import {test} from 'node:test';
import assert from 'node:assert/strict';
import type {Db,Queryable} from '../src/db/index.ts';
import type {AuthUser} from '../src/http/router.ts';
import {ShopStockReturnComposition,type ReturnStockHost,type ReturnSourceAuthority,type ReturnStockAcl} from '../src/services/shopStockReturnComposition.ts';
import {receivingDigest,type ShopReceivingStore} from '../src/services/shopReceivingStore.ts';
import type {SupplierReturnContext} from '../src/domain/shopSupplierReturn.ts';
const id=(n:number)=>'10000000-0000-4000-8000-'+String(n).padStart(12,'0');
const actor:AuthUser={id:id(1),phone:'fixture',name:null,roles:['client'],status:'active',owner_id:null};
const scope={organizationId:id(2),skuId:id(3)};
const stock={eventId:id(4),expectedVersion:2,action:{kind:'supplier_returned' as const,stockReceiptEventId:id(5),
  returnRef:id(6),quantity:1,reason:'Возврат'}};
const receiving={orderId:id(7),requestId:id(8),expectedVersion:1,legalScope:'legal-1',authorityRevision:'acl-1',
  observation:{kind:'return',receiptLineId:id(9),quantity:1,observedAt:'2026-12-01T10:00:00Z',evidenceRefs:[id(10)]}};
const context:SupplierReturnContext={orderId:receiving.orderId,clientId:actor.id,actorId:actor.id,
  legalScope:receiving.legalScope,authorityRevision:receiving.authorityRevision,receiptLineId:id(9),
  sourceEventId:id(11),sourceEventHash:'a'.repeat(64),sourceAttestationId:id(12),
  returnEventId:receiving.requestId,returnEventHash:'b'.repeat(64),receivingVersion:1,
  observedQuantity:2,priorSupplierReturns:0,requestedQuantity:1};
const before={...scope,version:2,initialized:true,onHand:2,reserved:0,quarantine:0,available:2};
const after={...before,version:3,onHand:1,available:1};
type Mode='ok'|'stock-fails'|'skip-guard'|'bad-ack'|'wrong-q'|'replay'|'retry'|'bad-source'|'bad-totals'|'denied-lock'|'seal-fails'|'missing-stock-row';
function fixture(mode:Mode='ok',enabled=true){
  const trace:string[]=[];let receipts=0,movements=0,attempts=0;let seal:string|null=null;
  let active:Queryable|null=null;
  const db={driver:'pg',tx:async<T>(work:(q:Queryable)=>Promise<T>)=>{
    for(;;){
      attempts++;const old=[receipts,movements] as const,oldSeal=seal;
      const original={sequence:2,event_id:id(5),actor_id:actor.id,at_ms:'100',
        payload:{kind:'received',receiptRef:mode==='bad-source'?id(99):id(13),quantity:2,reason:'Приход'}};
      const returned={sequence:3,event_id:stock.eventId,actor_id:actor.id,at_ms:'200',payload:stock.action};
      const q={one:async(sql:string)=>sql.includes('stock_return_pair_state')?
        {stock_return_pair_state:seal?'sealed':'pending',stock_return_pair_digest:seal}:original,
        query:async(sql:string,params:unknown[])=>{
          if(sql.includes('event_id in'))return movements&&mode!=='missing-stock-row'?[original,returned]:[original];
          if(sql.includes("payload->>'returnRef'"))return [{organization_id:scope.organizationId,sku_id:scope.skuId,event_id:stock.eventId}];
          if(sql.includes('update shop_receiving_events')){
            trace.push('seal');if(mode==='seal-fails'||seal)return [];
            seal=String(params[0]);return [{stock_return_pair_digest:seal}];
          }
          throw Error('unexpected query');
        }} as unknown as Queryable;
      active=q;
      try{
        const result=await work(q);
        if(mode==='retry'&&attempts===1)throw Error('retry');
        trace.push('commit');return result;
      }catch(e){[receipts,movements]=old;seal=oldSeal;trace.push('rollback');
        if(mode==='retry'&&attempts===1)continue;throw e;
      }finally{active=null;}
    }
  }} as Db;
  const rec={prepareStockedReturn:async(q:Queryable)=>{
    assert.equal(q,active);trace.push('prepare');
    return {context,append:async()=>{assert.equal(q,active);trace.push('receive');receipts++;
      return {orderId:receiving.orderId,appliedVersion:2,version:2};}};
  },inspectStockedReturn:async(q:Queryable)=>{
    assert.equal(q,active);return receipts?{...context,returnAttestationId:id(16),
      requestHash:receivingDigest(receiving),snapshotHash:'c'.repeat(64)}:null;
  }} as unknown as Pick<ShopReceivingStore,'prepareStockedReturn'|'inspectStockedReturn'>;
  const acl:ReturnStockAcl={write:async(q)=>{assert.equal(q,active);trace.push('write-acl');},
    read:async(q)=>{assert.equal(q,active);trace.push('read-acl');},snapshot:async()=>{throw Error('unexpected');}};
  const authority:ReturnSourceAuthority={lock:async(q)=>{assert.equal(q,active);trace.push('source-lock');return mode!=='denied-lock';},
    proof:async(q)=>{assert.equal(q,active);trace.push('proof');return {custody:{stockReceiptRef:id(13),
      stockOnHand:mode==='bad-totals'?3:2,stockReserved:0,stockQuarantine:0,stockVersion:2},binding:{}};}};
  const host:ReturnStockHost={append:(bound,a,g,who,s,c)=>bound.tx(async q=>{
    trace.push('org-lock');await a.write(q,who,s,c.action);await a.read(q,who,s);trace.push('sku-lock');
    if(mode!=='skip-guard')await g.reconcile(mode==='wrong-q'?{} as Queryable:q,who,s,
      {...c,mode:mode==='replay'?'replay':'append',stock:before});
    if(mode==='stock-fails')throw Error('stock insert failed');
    movements++;trace.push('stock');
    return {scope:s,eventId:c.eventId,replayed:false,stock:mode==='bad-ack'?before:after};
  })};
  return {service:new ShopStockReturnComposition(db,rec,acl,authority,host,enabled),trace,
    counts:()=>({receipts,movements,attempts}),seal:()=>seal};
}
const input={scope,stock,receiving};
test('one transaction: existing ACL, receiving preparation, source lock, stock guard, both acknowledgements',async()=>{
  const f=fixture();assert.deepEqual(await f.service.append(actor,'Bearer token',input),
    {orderId:receiving.orderId,receivingEventId:receiving.requestId,receivingVersion:2,stockEventId:stock.eventId,stockVersion:3});
  assert.deepEqual(f.trace,['org-lock','write-acl','prepare','source-lock','read-acl','sku-lock','proof','receive','stock','seal','commit']);
  assert.deepEqual(f.counts(),{receipts:1,movements:1,attempts:1});
});
test('stock insert failure rolls back receiving and stock in the mock transaction',async()=>{
  const f=fixture('stock-fails');await assert.rejects(f.service.append(actor,'Bearer token',input));
  assert.ok(f.trace.includes('receive'));assert.deepEqual(f.counts(),{receipts:0,movements:0,attempts:1});
});
test('missing guard and mismatched final acknowledgement roll back before commit',async()=>{
  for(const mode of ['skip-guard','bad-ack'] as const){
    const f=fixture(mode);await assert.rejects(f.service.append(actor,'Bearer token',input));
    assert.deepEqual(f.counts(),{receipts:0,movements:0,attempts:1});assert.equal(f.trace.includes('commit'),false);
  }
});
test('wrong transaction, replay, unknown source or mismatched canonical totals fail closed',async()=>{
  for(const mode of ['wrong-q','replay','bad-source','bad-totals','denied-lock'] as const){
    const f=fixture(mode);await assert.rejects(f.service.append(actor,'Bearer token',input));
    assert.equal(f.trace.includes('receive'),false);assert.deepEqual(f.counts(),{receipts:0,movements:0,attempts:1});
  }
});
test('database retry creates fresh preparation and yields only one committed pair',async()=>{
  const f=fixture('retry');await f.service.append(actor,'Bearer token',input);
  assert.equal(f.trace.filter(x=>x==='prepare').length,2);
  assert.deepEqual(f.counts(),{receipts:1,movements:1,attempts:2});
});
test('default off and mismatched quantities never enter transaction',async()=>{
  const f=fixture('ok',false);await assert.rejects(f.service.append(actor,'Bearer token',input));
  const g=fixture();await assert.rejects(g.service.append(actor,'Bearer token',{...input,stock:{...stock,action:{...stock.action,quantity:2}}}));
  assert.equal(f.counts().attempts,0);assert.equal(g.counts().attempts,0);
});

test('missing persisted stock row or failed seal rolls back both movements',async()=>{
  for(const mode of ['seal-fails','missing-stock-row'] as const){
    const f=fixture(mode);await assert.rejects(f.service.append(actor,'Bearer token',input));
    assert.deepEqual(f.counts(),{receipts:0,movements:0,attempts:1});assert.equal(f.seal(),null);
  }
});
test('successful transaction seals exact pair; retry does not retain prior seal',async()=>{
  for(const mode of ['ok','retry'] as const){
    const f=fixture(mode);await f.service.append(actor,'Bearer token',input);
    assert.match(f.seal()??'',/^[0-9a-f]{64}$/);assert.equal(f.counts().receipts,1);
  }
});
