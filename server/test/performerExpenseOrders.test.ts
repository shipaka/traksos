import {test} from 'node:test';
import assert from 'node:assert/strict';
import type {Queryable} from '../src/db/index.ts';
import {listExpenseOrderOptions} from '../src/services/performerExpenses.ts';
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

test('selector makes one scoped read, bounds page and emits last returned cursor',async()=>{
  const actor='00000000-0000-4000-8000-000000000003';
  let calls=0;
  const db:Queryable={
    async query(){throw new Error('Unexpected query');},
    async one<T>(sql:string,params?:unknown[]){
      calls++;
      assert.match(sql,/o\.performer_id=a\.id/);
      assert.match(sql,/deleted_at is null/);
      assert.match(sql,/admin_preview_until is null/);
      assert.deepEqual(params,[actor,period.fromDate,period.untilDate,null,null,2]);
      return {items:[first,second]} as unknown as T;
    }
  };
  const result=await listExpenseOrderOptions(db,actor,period.fromDate,period.untilDate,null,1);
  assert.deepEqual(result.items,[first]);
  assert.deepEqual(result.next,first);
  assert.equal(calls,1);
  await assert.rejects(()=>listExpenseOrderOptions(db,actor,period.fromDate,period.untilDate,null,51));
  assert.equal(calls,1);
});
test('selector rejects missing live actor instead of returning an empty success',async()=>{
  const db:Queryable={async query(){throw new Error('Unexpected query');},async one(){return null;}};
  await assert.rejects(()=>listExpenseOrderOptions(db,first.id,period.fromDate,period.untilDate));
});
