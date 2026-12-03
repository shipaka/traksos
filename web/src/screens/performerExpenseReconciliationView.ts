import {validExpensePeriod,type ExpensePeriod} from './performerExpenseView.ts';

type Amounts={earningsMinor:string;earningEntries:string;refundChargesMinor:string;
  adjustmentsMinor:string;payoutsMinor:string;ledgerEntries:string;expenseMinor:string|null;expenseEntries:string;
  earningsLessKnownExpensesMinor:string|null};
export type ReconciliationGroup=Amounts&{bucket:'order'|'unlinked'|'unavailable';orderId:string|null};
const object=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
const id=(v:unknown):v is string=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const count=(v:unknown):v is string=>typeof v==='string'&&/^(0|[1-9][0-9]{0,29})$/.test(v);
const signed=(v:unknown):v is string=>typeof v==='string'&&/^(0|-?[1-9][0-9]{0,29})$/.test(v);
function amounts(v:unknown):Amounts|null {
  if(!object(v)||!signed(v.earningsMinor)||!signed(v.refundChargesMinor)||!signed(v.adjustmentsMinor)||
    !signed(v.payoutsMinor)||!count(v.earningEntries)||!count(v.ledgerEntries)||!count(v.expenseEntries)||
    !(v.expenseMinor===null||(count(v.expenseMinor)&&v.expenseMinor!=='0')))return null;
  if(BigInt(v.earningEntries)>BigInt(v.ledgerEntries)||(v.expenseMinor===null)!==(v.expenseEntries==='0')||
    (v.earningEntries==='0'&&v.earningsMinor!=='0')||
    (v.ledgerEntries==='0'&&[v.refundChargesMinor,v.adjustmentsMinor,v.payoutsMinor].some(x=>x!=='0')))return null;
  const difference=v.expenseMinor!==null&&v.earningEntries!=='0'
    ?(BigInt(v.earningsMinor)-BigInt(v.expenseMinor)).toString():null;
  if(v.earningsLessKnownExpensesMinor!==difference)return null;
  return {earningsMinor:v.earningsMinor,earningEntries:v.earningEntries,refundChargesMinor:v.refundChargesMinor,
    adjustmentsMinor:v.adjustmentsMinor,payoutsMinor:v.payoutsMinor,ledgerEntries:v.ledgerEntries,
    expenseMinor:v.expenseMinor,expenseEntries:v.expenseEntries,earningsLessKnownExpensesMinor:difference};
}
function group(v:unknown,bucket:ReconciliationGroup['bucket']):ReconciliationGroup|null {
  if(!object(v)||v.bucket!==bucket||(bucket==='order'?!id(v.orderId):v.orderId!==null))return null;
  const a=amounts(v);
  return a&&(a.ledgerEntries!=='0'||a.expenseEntries!=='0')?{...a,bucket,orderId:v.orderId as string|null}:null;
}
export function decodeExpenseReconciliation(raw:unknown,p:ExpensePeriod,after:string|null,limit=30){
  if(!validExpensePeriod(p)||!object(raw)||raw.version!==1||raw.fromDate!==p.fromDate||raw.untilDate!==p.untilDate||
    raw.timeZone!=='Europe/Moscow'||raw.currency!=='RUB'||raw.basis!=='posting_date_and_expense_date'||
    raw.expenseCoverage!=='self_reported_partial'||raw.bankReceiptConfirmed!==false||raw.profitConfirmed!==false||
    !count(raw.totalOrders)||!Array.isArray(raw.groups)||!Number.isInteger(limit)||limit<1||limit>50||
    raw.groups.length>limit||(after!==null&&!id(after)))return null;
  const totals=amounts(raw.totals);
  const unlinked=raw.unlinked===null?null:group(raw.unlinked,'unlinked');
  const unavailable=raw.unavailable===null?null:group(raw.unavailable,'unavailable');
  if(!totals||(raw.unlinked!==null&&!unlinked)||(raw.unavailable!==null&&!unavailable))return null;
  let previous=after;
  const groups:ReconciliationGroup[]=[];
  for(const item of raw.groups){
    const g=group(item,'order');
    if(!g||!g.orderId||(previous!==null&&g.orderId<=previous))return null;
    groups.push(g);previous=g.orderId;
  }
  if(BigInt(raw.totalOrders)<BigInt(groups.length)||(raw.nextAfterOrderId!==null&&
    (!previous||raw.nextAfterOrderId!==previous||groups.length!==limit)))return null;
  const visible=[...groups,...(unlinked?[unlinked]:[]),...(unavailable?[unavailable]:[])];
  for(const k of ['ledgerEntries','earningEntries','expenseEntries'] as const){
    const sum=visible.reduce((n,g)=>n+BigInt(g[k]),0n);
    if(sum>BigInt(totals[k]))return null;
    if(after===null&&raw.nextAfterOrderId===null&&sum!==BigInt(totals[k]))return null;
  }
  if(visible.reduce((n,g)=>n+BigInt(g.expenseMinor??'0'),0n)>BigInt(totals.expenseMinor??'0'))return null;
  if(after===null&&raw.nextAfterOrderId===null){
    if(BigInt(raw.totalOrders)!==BigInt(groups.length))return null;
    for(const k of ['earningsMinor','refundChargesMinor','adjustmentsMinor','payoutsMinor','expenseMinor'] as const)
      if(visible.reduce((n,g)=>n+BigInt(g[k]??'0'),0n)!==BigInt(totals[k]??'0'))return null;
  }
  return {totals,groups,unlinked,unavailable,totalOrders:raw.totalOrders,
    nextAfterOrderId:raw.nextAfterOrderId as string|null};
}
export function reconciliationAmount(raw:string|null){
  if(!signed(raw))return 'Нет данных';
  const negative=raw.startsWith('-'),s=(negative?raw.slice(1):raw).padStart(3,'0');
  return (negative?'−':'')+s.slice(0,-2)+','+s.slice(-2)+' ₽';
}
export type ExpenseReconciliationPage=NonNullable<ReturnType<typeof decodeExpenseReconciliation>>;
