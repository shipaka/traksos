import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readStockReturnOptions,buildStockReturnReview,returnPanelActions,allowReturnPanelAction} from '../../web/src/screens/shopStockReturnPanelView.ts';
import type {ReturnGrant} from '../../web/src/screens/shopStockReturnClient.ts';
import type {ReceivingView} from '../../web/src/screens/shopReceivingView.ts';
const id=(n:number)=>'10000000-0000-4000-8000-'+String(n).padStart(12,'0');
const grant:ReturnGrant={actorId:id(1),sessionEpoch:'session-1',generation:'g1',organizationId:id(2),skuId:id(3),
  orderId:id(4),legalScope:'legal-1',authorityRevision:'acl-1',canAppend:true,canReceipt:true};
const view:ReceivingView={orderId:id(4),legalScope:'legal-1',authorityRevision:'acl-1',version:1,deliveriesClosed:false,
  lines:[],unallocated:{observed:0,returned:0,remaining:0},hasOpenDiscrepancy:false,events:[],
  returnChoices:[{lineId:id(5),productId:id(6),brand:'A',article:'123',sequence:1,remaining:2}]};
const {canAppend:_,canReceipt:__,...scope}=grant;
const choice={receiptLineId:id(5),stockReceiptEventId:id(7),stockVersion:2,maximum:2,warehouseLabel:'Основной',brand:'A',article:'123'};
const raw={...scope,receivingVersion:1,choices:[choice],evidence:[{referenceId:id(8),kind:'document',label:'Накладная'}]};
const draft={receiptLineId:id(5),quantity:'1',observedAt:'2026-12-01T10:00:00Z',reason:'Возврат',references:[id(8)]};
const ids={receivingEventId:id(9),stockEventId:id(10),returnRef:id(11)};
test('options must match exact actor, session, scope and receiving version',()=>{
  assert.ok(readStockReturnOptions(raw,grant,view));
  for(const delta of [{actorId:id(99)},{generation:'g2'},{sessionEpoch:'other'},{receivingVersion:2},{extra:true}])
    assert.equal(readStockReturnOptions({...raw,...delta},grant,view),null);
  assert.equal(readStockReturnOptions(raw,{...grant,canAppend:false},view),null);
});
test('foreign, duplicated, overstated or unverified allocations are not offered',()=>{
  for(const choices of [[{...choice,receiptLineId:id(99)}],[choice,choice],[{...choice,maximum:3}],
    [{...choice,article:'other'}],[{...choice,stockVersion:0}]])
    assert.equal(readStockReturnOptions({...raw,choices},grant,view),null);
  assert.equal(readStockReturnOptions({...raw,evidence:[raw.evidence[0],raw.evidence[0]]},grant,view),null);
});
test('review builds exact stock and receiving commands using confirmed options only',()=>{
  const options=readStockReturnOptions(raw,grant,view)!;
  const p=buildStockReturnReview(grant,view,options,draft,ids)!;
  assert.equal(p.stock.action.stockReceiptEventId,id(7));assert.equal(p.stock.expectedVersion,2);
  assert.equal(p.receiving.observation.receiptLineId,id(5));assert.equal(p.receiving.observation.quantity,1);
  assert.deepEqual(p.receiving.observation.evidenceRefs,[id(8)]);assert.equal(p.stock.action.reason,'Возврат');
});
test('over-cap quantity, missing evidence, foreign document, future time and duplicate IDs are blocked',()=>{
  const options=readStockReturnOptions(raw,grant,view)!;
  for(const delta of [{quantity:'3'},{references:[]},{references:[id(99)]},{reason:' '},{observedAt:'2999-01-01T00:00:00Z'}])
    assert.equal(buildStockReturnReview(grant,view,options,{...draft,...delta},ids),null);
  assert.equal(buildStockReturnReview(grant,view,options,draft,{...ids,stockEventId:ids.receivingEventId}),null);
});
test('unknown outcome permits only refresh and manual receipt, not another review',()=>{
  const options=readStockReturnOptions(raw,grant,view)!;
  assert.deepEqual(returnPanelActions({state:'unresolved'},grant,options),{refresh:true,receipt:true,review:false});
  assert.deepEqual(returnPanelActions({state:'busy'},grant,options),{refresh:false,receipt:false,review:false});
  assert.equal(returnPanelActions({state:'idle'},grant,options).review,true);
  assert.equal(returnPanelActions({state:'idle'},grant,null).review,false);
});
test('stale or hidden render cannot dispatch even if its old button remains mounted',()=>{
  assert.equal(allowReturnPanelAction('v1','v1',true),true);
  assert.equal(allowReturnPanelAction('v1','v2',true),false);
  assert.equal(allowReturnPanelAction('v1','v1',false),false);
  assert.equal(allowReturnPanelAction('','',true),false);
});
