import type {ExpenseItem} from './performerExpenseView.ts';
type Status='unknown'|'no_confirmed_reimbursement'|'partial'|'full'|'refunded';
const object=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
const int=(v:unknown,min:number,max:number):v is number=>typeof v==='number'&&Number.isInteger(v)&&v>=min&&v<=max;
export type ReimbursementStatusView={status:Status;confirmedClientReimbursementMinor:number|null;capturedMinor:number|null;refundedMinor:number|null};
export function decodeReimbursementStatus(raw:unknown,item:ExpenseItem,revision:number|null):ReimbursementStatusView|null{
  if(item.voided||!object(raw)||raw.version!==1||raw.expenseId!==item.id||raw.currency!=='RUB'||
    raw.sourceAmountMinor!==item.amountMinor||raw.revision!==revision||
    raw.evidenceBasis!=='verified_client_payment_components'||raw.bankReceiptConfirmed!==false||
    raw.changesLedger!==false||raw.includeInLedgerTotals!==false||raw.includeInExpenseTotals!==false)return null;
  if(raw.status==='unknown'){
    if(raw.confirmedClientReimbursementMinor!==null||raw.capturedMinor!==null||raw.refundedMinor!==null)return null;
    return {status:'unknown',confirmedClientReimbursementMinor:null,capturedMinor:null,refundedMinor:null};
  }
  if(!int(raw.capturedMinor,0,item.amountMinor)||!int(raw.refundedMinor,0,raw.capturedMinor)||
    !int(raw.confirmedClientReimbursementMinor,0,item.amountMinor)||
    raw.capturedMinor-raw.refundedMinor!==raw.confirmedClientReimbursementMinor)return null;
  const net=raw.confirmedClientReimbursementMinor;
  const status:Status=raw.capturedMinor===0?'no_confirmed_reimbursement':
    net===0?'refunded':net===item.amountMinor?'full':'partial';
  if(raw.status!==status)return null;
  return {status,confirmedClientReimbursementMinor:net,capturedMinor:raw.capturedMinor,refundedMinor:raw.refundedMinor};
}
export const reimbursementStatusLabels:Record<Status,string>={
  unknown:'Нет достаточных подтверждений',no_confirmed_reimbursement:'Подтверждённая оплата отсутствует',
  partial:'Частично оплачено клиентом',full:'Оплачено клиентом полностью',refunded:'Подтверждённая оплата возвращена'
};
