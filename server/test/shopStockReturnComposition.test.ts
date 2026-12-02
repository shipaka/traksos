import {test} from 'node:test';
import assert from 'node:assert/strict';
import type {Db,Queryable} from '../src/db/index.ts';
import type {AuthUser} from '../src/http/router.ts';
import {ShopStockReturnComposition,type ReturnStockHost,type ReturnSourceAuthority,type ReturnStockAcl} from '../src/services/shopStockReturnComposition.ts';
import type {ShopReceivingStore} from '../src/services/shopReceivingStore.ts';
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
type Mode='ok'|'stock-fails'|'skip-guard'|'bad-ack'|'wrong-q'|'replay'|'retry'|'bad-source'|'bad-totals'|'denied-lock';
function fixture(mode:Mode='ok',enabled=true){
  const trace:string[]=[];let receipts=0,movements=0,attempts=0;
  let active:Queryable|null=null;
  const db={driver:'pg',tx:async<T>(work:(q:Queryable)=>Promise<T>)=>{
    for(;;){
      attempts++;const old=[receipts,movements];const q={one:async()=>({event_id:id(5),
        payload:{kind:'received',receiptRef:mode==='bad-source'?id(99):id(13),quantity:2,reason:'Приход'}})} as unknown as Queryable;
      active=q;
      try{
        const result=await work(q);
        if(mode==='retry'&&attempts===1)throw Error('retry');
        trace.push('commit');return result;
      }catch(e){[receipts,movements]=old;trace.push('rollback');
        if(mode==='retry'&&attempts===1)continue;throw e;
      }finally{active=null;}
    }
  }} as Db;
  const rec={prepareStockedReturn:async(q:Queryable)=>{
    assert.equal(q,active);trace.push('prepare');
    return {context,append:async()=>{assert.equal(q,active);trace.push('receive');receipts++;
      return {orderId:receiving.orderId,appliedVersion:2,version:2};}};
  }} as unknown as Pick<ShopReceivingStore,'prepareStockedReturn'>;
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
    counts:()=>({receipts,movements,attempts})};
}
const input={scope,stock,receiving};
test('one transaction: existing ACL, receiving preparation, source lock, stock guard, both acknowledgements',async()=>{
  const f=fixture();assert.deepEqual(await f.service.append(actor,'Bearer token',input),
    {orderId:receiving.orderId,receivingEventId:receiving.requestId,receivingVersion:2,stockEventId:stock.eventId,stockVersion:3});
  assert.deepEqual(f.trace,['org-lock','write-acl','prepare','source-lock','read-acl','sku-lock','proof','receive','stock','commit']);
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
