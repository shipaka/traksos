import {test} from 'node:test';
import assert from 'node:assert/strict';
import {decodeExpenseOrders,decodeExpensePage} from '../../web/src/screens/performerExpenseView.ts';

const period={fromDate:'2026-11-01',untilDate:'2026-12-01'};
const first={id:'00000000-0000-4000-8000-000000000002',createdOn:'2026-11-20'};
const second={id:'00000000-0000-4000-8000-000000000001',createdOn:'2026-11-20'};
const page={...period,version:1,timeZone:'Europe/Moscow',items:[first,second],next:null};

test('order selection only projects bounded identifiers and Moscow dates',()=>{
  assert.deepEqual(decodeExpenseOrders({...page,items:[{...first,extra:'ignored'},second]},period,null),
    {items:[first,second],next:null});
  assert.equal(decodeExpenseOrders({...page,fromDate:'2026-10-01'},period,null),null);
  assert.equal(decodeExpenseOrders({...page,items:[{...first,createdOn:'2026-12-01'}]},period,null),null);
  assert.equal(decodeExpenseOrders({...page,items:[{...first,createdOn:'2026-11-31'}]},period,null),null);
});
test('order selector rejects duplicate, out of order and fabricated cursor boundaries',()=>{
  assert.equal(decodeExpenseOrders({...page,items:[first,first]},period,null),null);
  assert.equal(decodeExpenseOrders({...page,items:[second,first]},period,null),null);
  assert.equal(decodeExpenseOrders({...page,next:first},period,null,2),null);
  assert.deepEqual(decodeExpenseOrders({...page,next:second},period,null,2),{items:[first,second],next:second});
  assert.equal(decodeExpenseOrders(page,period,first),null);
});
test('unavailable linked order stays distinguishable from an unlinked expense',()=>{
  const item={id:first.id,spentOn:first.createdOn,category:'fuel',amountMinor:100,
    orderId:null,voided:false,replacesExpenseId:null,replaced:false,linkedToOrder:true};
  const history={...period,timeZone:'Europe/Moscow',currency:'RUB',complete:false,
    coverage:'self_reported_partial',items:[item],next:null};
  assert.deepEqual(decodeExpensePage(history,period,null)?.items,[item]);
  assert.equal(decodeExpensePage({...history,items:[{...item,orderId:second.id,linkedToOrder:false}]},period,null),null);
  assert.equal(decodeExpensePage({...history,items:[{...item,linkedToOrder:'true'}]},period,null),null);
});
