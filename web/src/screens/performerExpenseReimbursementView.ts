import type {ExpenseItem} from './performerExpenseView.ts';
const object=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
const uuid=(v:unknown):v is string=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const int=(v:unknown,min:number,max:number):v is number=>typeof v==='number'&&Number.isInteger(v)&&v>=min&&v<=max;
const signed=(v:unknown):v is string=>typeof v==='string'&&/^(0|-?[1-9][0-9]{0,29})$/.test(v);
const count=(v:unknown):v is string=>typeof v==='string'&&/^(0|[1-9][0-9]{0,29})$/.test(v);
type Context={orderId:string;costMinor:number;earningMinor:string;refundChargesMinor:string;payoutMinor:string;postingEntries:string;workPaymentLinkedEarningEntries:string};
export type ReimbursementEvidence={basis:'direct'|'allocated'|'unlinked';revision:number|null;estimatedReimbursementMinor:number|null;
  unavailableMinor:number;unlinkedMinor:number;contexts:Context[]};
export function decodeReimbursementEvidence(raw:unknown,item:ExpenseItem):ReimbursementEvidence|null{
  if(item.voided||!object(raw)||raw.version!==1||raw.expenseId!==item.id||raw.currency!=='RUB'||
    raw.category!==item.category||raw.amountMinor!==item.amountMinor||raw.spentOn!==item.spentOn||
    raw.contextBasis!=='all_recorded_order_postings'||raw.reimbursementStatus!=='unknown'||raw.confirmedReimbursementMinor!==null||
    raw.bankReceiptConfirmed!==false||raw.changesLedger!==false||raw.includeContextInExpenseTotals!==false||
    (raw.basis!=='direct'&&raw.basis!=='allocated'&&raw.basis!=='unlinked')||
    !int(raw.unavailableMinor,0,item.amountMinor)||!int(raw.unlinkedMinor,0,item.amountMinor)||
    !Array.isArray(raw.contexts)||raw.contexts.length>20||
    (raw.estimatedReimbursementMinor!==null&&!int(raw.estimatedReimbursementMinor,0,item.amountMinor)))return null;
  if(raw.basis==='allocated'){
    if(!int(raw.revision,1,2147483647)||raw.unlinkedMinor!==0||item.orderId!==null||item.linkedToOrder!==false)return null;
  }else if(raw.revision!==null||raw.estimatedReimbursementMinor!==null)return null;
  const contexts:Context[]=[];
  for(const c of raw.contexts){
    if(!object(c)||!uuid(c.orderId)||contexts.some(x=>x.orderId===c.orderId)||!int(c.costMinor,0,item.amountMinor)||
      !signed(c.earningMinor)||!signed(c.refundChargesMinor)||!signed(c.payoutMinor)||!count(c.postingEntries)||
      !count(c.workPaymentLinkedEarningEntries)||BigInt(c.workPaymentLinkedEarningEntries)>BigInt(c.postingEntries)||
      (c.postingEntries==='0'&&[c.earningMinor,c.refundChargesMinor,c.payoutMinor].some(n=>n!=='0')))return null;
    contexts.push({orderId:c.orderId,costMinor:c.costMinor,earningMinor:c.earningMinor,refundChargesMinor:c.refundChargesMinor,
      payoutMinor:c.payoutMinor,postingEntries:c.postingEntries,workPaymentLinkedEarningEntries:c.workPaymentLinkedEarningEntries});
  }
  if(contexts.reduce((n,c)=>n+c.costMinor,0)+raw.unavailableMinor+raw.unlinkedMinor!==item.amountMinor)return null;
  if(raw.basis==='direct'&&(raw.unlinkedMinor!==0||contexts.length>1||
    (item.orderId!==null?contexts[0]?.orderId!==item.orderId||raw.unavailableMinor!==0:
      contexts.length!==0||item.linkedToOrder!==true||raw.unavailableMinor!==item.amountMinor)))return null;
  if(raw.basis==='unlinked'&&(contexts.length!==0||raw.unavailableMinor!==0||raw.unlinkedMinor!==item.amountMinor||
    item.orderId!==null||item.linkedToOrder!==false))return null;
  return {basis:raw.basis,revision:raw.revision as number|null,estimatedReimbursementMinor:raw.estimatedReimbursementMinor,
    unavailableMinor:raw.unavailableMinor,unlinkedMinor:raw.unlinkedMinor,contexts};
}
