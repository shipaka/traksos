import {test} from 'node:test';
import assert from 'node:assert/strict';
import type {Db} from '../src/db/index.ts';
import {Router} from '../src/http/router.ts';
import {registerShopReceivingRoutes,SHOP_RECEIVING_READ,SHOP_RECEIVING_APPEND} from '../src/http/shopReceivingRoutes.ts';
import {reconcileShopReceiving} from '../src/domain/shopReceivingReconciliation.ts';
import {receivingOrderLines,readReceivingView} from '../../web/src/screens/shopReceivingView.ts';
const id=(n:number)=>'10000000-0000-4000-8000-'+String(n).padStart(12,'0');
const orderId=id(1),productId=id(2);
const order={orderId,items:[{productId,name:'Filter',brand:'A',article:'123',qty:5,price:100,inStock:false}]};
const expected=receivingOrderLines(order.items)!;
const common={orderId,actorId:id(3),observedAt:'2026-12-01T10:00:00Z',evidenceRefs:[id(4)]};
const batch={...common,eventId:id(5),sequence:1,kind:'batch',lines:[
  {lineId:id(6),orderProductId:productId,brand:'A',article:'123',quantity:2,condition:'intact',decision:'accepted',evidenceRefs:[]}]};
const returned={...common,eventId:id(7),sequence:2,kind:'return',receiptLineId:id(6),quantity:1};
const close={...common,eventId:id(8),sequence:3,kind:'delivery_closed'};
function payload(){
  const report=reconcileShopReceiving(order,[batch,returned,close]);
  const {evidenceRefs:_,lines,...b}=batch;
  const {evidenceRefs:_r,...r}=returned;
  const {evidenceRefs:_c,...c}=close;
  return {orderId,legalScope:'legal-1',authorityRevision:'acl-1',version:3,report,events:[
    {...b,evidenceCount:1,lines:lines.map(({evidenceRefs,...line})=>({...line,evidenceCount:evidenceRefs.length}))},
    {...r,evidenceCount:1},{...c,evidenceCount:1}]};
}
test('receiving registrar is default off and requires real injected providers',()=>{
  const db={driver:'pg'} as Db,r=new Router(),available=async()=>true,authority=async()=>null,evidence=async()=>null;
  assert.equal(registerShopReceivingRoutes(r,db,{available,authority,evidence}),false);
  assert.equal(registerShopReceivingRoutes(r,db,{enabled:true,available,authority}),false);
  assert.equal(r.match('POST',SHOP_RECEIVING_READ),null);
  assert.equal(registerShopReceivingRoutes(r,db,{enabled:true,available,authority,evidence}),true);
  assert.equal(r.match('POST',SHOP_RECEIVING_READ)?.route.auth,true);
  assert.equal(r.match('POST',SHOP_RECEIVING_APPEND)?.route.auth,true);
});
test('client independently reconstructs net accepted and closure',()=>{
  const view=readReceivingView(payload(),orderId,expected);
  assert.ok(view);
  assert.equal(view.lines[0].acceptedNet,1);
  assert.equal(view.lines[0].deliveryShortage,4);
  assert.equal(view.hasOpenDiscrepancy,true);
  assert.equal(view.events.length,3);
  assert.equal(readReceivingView(payload(),id(99),expected),null);
  assert.equal(readReceivingView(payload(),orderId,[{...expected[0],qty:6}]),null);
});
test('client rejects tampered summaries, replayed lines, extra evidence IDs and foreign order',()=>{
  const a=payload();a.report.lines[0].acceptedNet=5;assert.equal(readReceivingView(a,orderId,expected),null);
  const b=payload();b.events[1].orderId=id(99);assert.equal(readReceivingView(b,orderId,expected),null);
  const c=payload();const corrupt={...c,events:[{...c.events[0],evidenceRefs:[id(4)]},...c.events.slice(1)]};
  assert.equal(readReceivingView(corrupt,orderId,expected),null);
  const d=payload();const badReturn={...d,events:[d.events[0],{...d.events[1],quantity:3},d.events[2]]};
  assert.equal(readReceivingView(badReturn,orderId,expected),null);
});
