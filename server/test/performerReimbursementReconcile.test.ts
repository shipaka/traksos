import {test} from 'node:test';
import assert from 'node:assert/strict';
import {reconcilePerformerReimbursement,unknownReimbursement,type ReimbursementScope} from '../src/domain/performerReimbursementReconcile.ts';
import {decodeReimbursementStatus} from '../../web/src/screens/performerReimbursementStatusView.ts';
import type {ExpenseItem} from '../../web/src/screens/performerExpenseView.ts';

const id=(n:number)=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const actor=id(1),expense=id(2),order=id(3),otherExpense=id(4),pay=id(5),otherOrder=id(6);
const scope:ReimbursementScope={performerId:actor,expenseId:expense,revision:null,sourceAmountMinor:1000,targets:[{orderId:order,costMinor:1000}]};
const money=(authorizedMinor:number,capturedMinor:number,refundedMinor:number)=>({authorizedMinor,capturedMinor,refundedMinor});
function evidence(captured=600,refunded=100){
  const shares=[{performerId:actor,expenseId:expense,revision:null,...money(1000,captured,refunded)},
    {performerId:actor,expenseId:otherExpense,revision:null,...money(500,500,0)}];
  const components=[{componentId:'materials',purpose:'expense_reimbursement',shares,...money(1500,captured+500,refunded)},
    {componentId:'work',purpose:'other',shares:[],...money(2000,2000,0)}];
  const payment={paymentId:pay,currency:'RUB',verification:'independently_verified',components,...money(3500,captured+2500,refunded)};
  return {version:1,coverage:'complete',performerId:actor,expenseId:expense,revision:null,orders:[
    {orderId:order,coverage:'complete',payments:[payment]}]};
}
test('partial client payment and refund are exact, work and other expense excluded',()=>{
  const result=reconcilePerformerReimbursement(scope,evidence());
  assert.deepEqual(result,{status:'partial',confirmedClientReimbursementMinor:500,capturedMinor:600,refundedMinor:100,
    bankReceiptConfirmed:false,changesLedger:false});
});
test('full, refunded and verified absence are distinct from unknown',()=>{
  assert.equal(reconcilePerformerReimbursement(scope,evidence(1000,0)).status,'full');
  assert.equal(reconcilePerformerReimbursement(scope,evidence(600,600)).status,'refunded');
  assert.equal(reconcilePerformerReimbursement(scope,evidence(0,0)).status,'no_confirmed_reimbursement');
  assert.deepEqual(reconcilePerformerReimbursement(scope,null),unknownReimbursement());
});
test('incomplete coverage and unverified payment never imply zero or settlement',()=>{
  const data=evidence();data.orders[0]!.coverage='partial';
  assert.deepEqual(reconcilePerformerReimbursement(scope,data),unknownReimbursement());
  const unverified=evidence();unverified.orders[0]!.payments[0]!.verification='self_declared';
  assert.deepEqual(reconcilePerformerReimbursement(scope,unverified),unknownReimbursement());
  assert.deepEqual(reconcilePerformerReimbursement(scope,{...evidence(),revision:2}),unknownReimbursement());
});
test('payment, component and share duplicate or one-minor-unit mismatch fail closed',()=>{
  const d=evidence();d.orders[0]!.payments.push(d.orders[0]!.payments[0]!);
  const c=evidence();c.orders[0]!.payments[0]!.components[1]!.componentId='materials';
  const s=evidence();s.orders[0]!.payments[0]!.components[0]!.shares[1]!.expenseId=expense;
  const m=evidence();m.orders[0]!.payments[0]!.capturedMinor++;
  const r=evidence();r.orders[0]!.payments[0]!.components[0]!.shares[0]!.refundedMinor++;
  for(const raw of [d,c,s,m,r])assert.deepEqual(reconcilePerformerReimbursement(scope,raw),unknownReimbursement());
});
test('split target authorization cannot exceed allocated share or use wrong performer/revision',()=>{
  const split={...scope,revision:1,targets:[{orderId:order,costMinor:500},{orderId:otherOrder,costMinor:500}]};
  const data=evidence();const revised={...data,revision:1,orders:[...data.orders,{orderId:otherOrder,coverage:'complete',payments:[]}]};
  revised.orders[0]!.payments[0]!.components[0]!.shares[0]!.revision=1 as unknown as null;
  assert.deepEqual(reconcilePerformerReimbursement(split,revised),unknownReimbursement());
  const wrong=evidence();wrong.orders[0]!.payments[0]!.components[0]!.shares[0]!.performerId=id(9);
  assert.deepEqual(reconcilePerformerReimbursement(scope,wrong),unknownReimbursement());
});
test('client decoder rejects arithmetic mismatch, settlement claims and stale revision',()=>{
  const item:ExpenseItem={id:expense,amountMinor:1000,spentOn:'2026-11-20',category:'materials',
    orderId:order,linkedToOrder:true,voided:false,replaced:false,replacesExpenseId:null};
  const result={version:1,expenseId:expense,currency:'RUB',sourceAmountMinor:1000,revision:null,
    evidenceBasis:'verified_client_payment_components',includeInLedgerTotals:false,includeInExpenseTotals:false,
    ...reconcilePerformerReimbursement(scope,evidence())};
  assert.equal(decodeReimbursementStatus(result,item,null)?.status,'partial');
  for(const raw of [{...result,status:'full'},{...result,capturedMinor:601},{...result,bankReceiptConfirmed:true},
    {...result,includeInLedgerTotals:true},{...result,revision:2}])assert.equal(decodeReimbursementStatus(raw,item,null),null);
});
