import {test} from 'node:test';
import assert from 'node:assert/strict';
import {ShopStockReturnClient,readStockReturnPair,readStockReturnReceipt,
  type ReturnGrant,type ReturnJournal,type ReturnTransport,type StockReturnPair,type ReturnReceipt} from '../../web/src/screens/shopStockReturnClient.ts';
const id=(n:number)=>'10000000-0000-4000-8000-'+String(n).padStart(12,'0');
const pair:StockReturnPair={scope:{organizationId:id(2),skuId:id(3)},stock:{eventId:id(4),expectedVersion:2,
  action:{kind:'supplier_returned',stockReceiptEventId:id(5),returnRef:id(6),quantity:1,reason:'Возврат'}},
  receiving:{orderId:id(7),requestId:id(8),expectedVersion:1,legalScope:'legal-1',authorityRevision:'acl-1',
    observation:{kind:'return',receiptLineId:id(9),quantity:1,observedAt:'2026-12-01T10:00:00Z',evidenceRefs:[id(10)]}}};
const confirmed:ReturnReceipt={status:'confirmed',orderId:id(7),receivingEventId:id(8),receivingVersion:2,stockEventId:id(4),stockVersion:3};
const grant:ReturnGrant={actorId:id(1),sessionEpoch:'session-1',generation:'g1',organizationId:id(2),skuId:id(3),
  orderId:id(7),legalScope:'legal-1',authorityRevision:'acl-1',canAppend:true,canReceipt:true};
function fixture(enabled=true){
  let current:ReturnGrant|null=grant,online=true,ack:unknown=confirmed,reserve=true,complete=true;
  let pending:{actorId:string;pair:StockReturnPair}|null=null;
  const trace:string[]=[],history:ReturnReceipt[]=[];
  let hold:Promise<void>|null=null;
  const journal:ReturnJournal={
    read:async()=>{trace.push('read');return pending?{state:'pending',entry:structuredClone(pending)}:{state:'empty'};},
    reserve:async(_g,e)=>{trace.push('reserve');if(pending||!reserve)return false;pending=structuredClone(e);return true;},
    complete:async(_g,e,r)=>{trace.push('complete');if(!complete||JSON.stringify(e)!==JSON.stringify(pending))return false;
      history.push(structuredClone(r));pending=null;return true;},
    history:async()=>history,
  };
  const transport:ReturnTransport={send:async(op,_g,p)=>{trace.push(op);assert.deepEqual(p,pair);if(hold)await hold;
    if(ack instanceof Error)throw ack;return ack;}};
  const create=()=>new ShopStockReturnClient(()=>current,()=>online,journal,transport,enabled);
  return {client:create(),create,trace,history,pending:()=>pending,
    grant:(g:ReturnGrant|null)=>{current=g;},online:(v:boolean)=>{online=v;},
    ack:(v:unknown)=>{ack=v;},reserve:(v:boolean)=>{reserve=v;},complete:(v:boolean)=>{complete=v;},
    hold:(v:Promise<void>)=>{hold=v;}};
}
test('strict pair and exact minimal positive confirmation',()=>{
  assert.deepEqual(readStockReturnPair(pair),pair);
  assert.equal(readStockReturnPair({...pair,actorId:id(1)}),null);
  assert.equal(readStockReturnPair({...pair,stock:{...pair.stock,action:{...pair.stock.action,quantity:2}}}),null);
  assert.deepEqual(readStockReturnReceipt(confirmed,pair),confirmed);
  assert.equal(readStockReturnReceipt({...confirmed,private:'x'},pair),null);
  assert.equal(readStockReturnReceipt({...confirmed,stockVersion:4},pair),null);
});
test('durable reservation precedes send, exact positive result completes and retains history',async()=>{
  const f=fixture();assert.deepEqual(await f.client.submit(pair,true),{state:'confirmed',receipt:confirmed});
  assert.deepEqual(f.trace,['read','reserve','append','complete']);assert.equal(f.pending(),null);assert.deepEqual(f.history,[confirmed]);
});
test('unknown outcome survives controller restart; only manual receipt, never append replay',async()=>{
  const f=fixture();f.ack(new Error('network'));
  assert.deepEqual(await f.client.submit(pair,true),{state:'unresolved'});assert.ok(f.pending());
  const restored=f.create();assert.deepEqual(await restored.refresh(),{state:'unresolved'});
  assert.deepEqual(await restored.submit(pair,true),{state:'unresolved'});
  f.ack(confirmed);assert.deepEqual(await restored.checkReceipt(),{state:'confirmed',receipt:confirmed});
  assert.equal(f.trace.filter(x=>x==='append').length,1);assert.equal(f.trace.filter(x=>x==='receipt').length,1);
});
test('unavailable journal, explicit review and default off fail before sending',async()=>{
  const f=fixture();f.reserve(false);assert.deepEqual(await f.client.submit(pair,true),{state:'blocked'});
  const g=fixture();assert.deepEqual(await g.client.submit(pair,false),{state:'blocked'});
  const h=fixture(false);assert.deepEqual(await h.client.submit(pair,true),{state:'disabled'});
  for(const x of [f,g,h])assert.equal(x.trace.includes('append'),false);
});
test('scope change and account switch cannot disclose or replay pending pair',async()=>{
  const f=fixture();f.ack({status:'unresolved'});await f.client.submit(pair,true);
  f.grant({...grant,actorId:id(99)});assert.deepEqual(await f.client.checkReceipt(),{state:'blocked'});
  f.grant({...grant,orderId:id(98)});assert.deepEqual(await f.client.checkReceipt(),{state:'blocked'});
  assert.equal(f.trace.includes('receipt'),false);assert.ok(f.pending());
});
test('late response on invalidation never completes and blocks concurrent local dispatch',async()=>{
  const f=fixture();let release!:()=>void;f.hold(new Promise<void>(r=>{release=r;}));
  const task=f.client.submit(pair,true);
  while(!f.trace.includes('append'))await Promise.resolve();
  f.client.invalidate();assert.deepEqual(await f.client.submit(pair,true),{state:'busy'});
  release();assert.deepEqual(await task,{state:'disabled'});assert.ok(f.pending());assert.equal(f.trace.includes('complete'),false);
});
test('unconfirmed or failed durable completion retains pending request',async()=>{
  for(const ack of [{status:'unresolved'},{...confirmed,stockVersion:9},confirmed]){
    const f=fixture();f.ack(ack);f.complete(false);
    assert.deepEqual(await f.client.submit(pair,true),{state:'unresolved'});assert.ok(f.pending());assert.equal(f.history.length,0);
  }
});
