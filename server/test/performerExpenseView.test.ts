import {test} from 'node:test';
import assert from 'node:assert/strict';
import {expenseMinor,expenseDraftPayload,decodeExpensePage,decodeExpenseSummary,confirmsExpenseAction,
  type ExpenseAction} from '../../web/src/screens/performerExpenseView.ts';

const period={fromDate:'2026-11-01',untilDate:'2026-12-01'};
const meta={...period,timeZone:'Europe/Moscow',currency:'RUB',complete:false};
const id='00000000-0000-4000-8000-000000000001',id2='00000000-0000-4000-8000-000000000002';
const entry={id,spentOn:'2026-11-29',category:'fuel',amountMinor:1250,orderId:null,voided:false,replacesExpenseId:null};
test('expense amount and date validation uses exact bounded minor units',()=>{
  assert.equal(expenseMinor('12,05'),1205);
  assert.equal(expenseMinor('21474836.47'),2147483647);
  for(const x of ['0','-1','1e3','1.001','21474836.48','NaN','1 000'])assert.equal(expenseMinor(x),null);
  const draft={spentOn:'2026-11-29',category:'fuel' as const,amount:'12.50',orderId:null};
  assert.deepEqual(expenseDraftPayload(draft,'2026-11-30',id),{requestId:id,spentOn:draft.spentOn,category:'fuel',amountMinor:1250,orderId:null});
  assert.equal(expenseDraftPayload({...draft,spentOn:'2026-02-30'},'2026-11-30',id),null);
  assert.equal(expenseDraftPayload({...draft,spentOn:'2026-12-01'},'2026-11-30',id),null);
});
test('private expense page validates scope, cursor, status and duplicate rows',()=>{
  const item={...entry,replaced:false};
  const page={...meta,coverage:'self_reported_partial',items:[item],next:{spentOn:item.spentOn,id:item.id}};
  assert.deepEqual(decodeExpensePage(page,period,null,1),{items:[item],next:page.next});
  assert.equal(decodeExpensePage({...page,fromDate:'2026-10-01'},period,null,1),null);
  assert.equal(decodeExpensePage({...page,next:{spentOn:item.spentOn,id:id2}},period,null,1),null);
  assert.equal(decodeExpensePage(page,period,{spentOn:item.spentOn,id:item.id},1),null);
  assert.equal(decodeExpensePage({...page,next:null,items:[item,item]},period,null,2),null);
  assert.equal(decodeExpensePage({...page,items:[{...item,replaced:true}]},period,null,1),null);
});
test('summary distinguishes no known expenses and checks exact category arithmetic',()=>{
  const empty={...meta,coverage:'unknown',bankReceiptConfirmed:false,totalMinor:null,entries:'0',categories:[]};
  assert.deepEqual(decodeExpenseSummary(empty,period),{totalMinor:null,entries:'0',categories:[]});
  assert.equal(decodeExpenseSummary({...empty,totalMinor:'0'},period),null);
  const partial={...empty,coverage:'self_reported_partial',totalMinor:'9007199254740993',entries:'2',
    categories:[{category:'fuel',amountMinor:'9007199254740992',entries:'1'},{category:'parking',amountMinor:'1',entries:'1'}]};
  assert.equal(decodeExpenseSummary(partial,period)?.totalMinor,'9007199254740993');
  assert.equal(decodeExpenseSummary({...partial,totalMinor:'9007199254740992'},period),null);
});
test('only matching canonical expense mutation response confirms an explicit retry',()=>{
  const a:ExpenseAction={kind:'create',id:null,body:{requestId:id2,spentOn:'2026-11-29',category:'fuel',amountMinor:1250,orderId:null}};
  assert.equal(confirmsExpenseAction(entry,a),true);
  assert.equal(confirmsExpenseAction({...entry,amountMinor:1251},a),false);
  assert.equal(confirmsExpenseAction({...entry,replacesExpenseId:id2},a),false);
  assert.equal(confirmsExpenseAction(entry,{kind:'void',id}),false);
  assert.equal(confirmsExpenseAction({...entry,voided:true},{kind:'void',id}),true);
});
