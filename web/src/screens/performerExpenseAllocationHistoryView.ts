import {decodeExpenseReconciliation,type ExpenseReconciliationPage} from './performerExpenseReconciliationView.ts';
import type {ExpensePeriod} from './performerExpenseView.ts';

const record=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
const uuid=(v:unknown):v is string=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const int=(v:unknown,min:number,max:number):v is number=>typeof v==='number'&&Number.isInteger(v)&&v>=min&&v<=max;
const count=(v:unknown):v is string=>typeof v==='string'&&/^(0|[1-9][0-9]{0,29})$/.test(v);
function date(v:unknown):v is string{
  if(typeof v!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(v)||v.startsWith('0000-'))return false;
  const ms=Date.parse(v+'T00:00:00Z');return Number.isFinite(ms)&&new Date(ms).toISOString().slice(0,10)===v;
}
const max=2147483647;
type Part={orderId:string|null;available:boolean;weight:number;amountMinor:number};
export type AllocationHistoryItem={expenseId:string;revision:number;action:'save'|'cancel';purpose:'tool'|'shared'|null;
  sourceAmountMinor:number;sourceSpentOn:string;expectedReimbursementMinor:number|null;allocations:Part[]};
export type AllocationHistory={expenseId:string;sourceActive:boolean;currentRevision:number;effective:boolean;
  items:AllocationHistoryItem[];nextBeforeRevision:number|null};
function item(v:unknown,expenseId:string):AllocationHistoryItem|null{
  if(!record(v)||v.expenseId!==expenseId||!int(v.revision,1,max)||
    (v.action!=='save'&&v.action!=='cancel')||!int(v.sourceAmountMinor,1,max)||!date(v.sourceSpentOn)||
    !Array.isArray(v.allocations))return null;
  if(v.action==='cancel'){
    if(v.purpose!==null||v.expectedReimbursementMinor!==null||v.allocations.length)return null;
    return {expenseId,revision:v.revision,action:'cancel',purpose:null,sourceAmountMinor:v.sourceAmountMinor,
      sourceSpentOn:v.sourceSpentOn,expectedReimbursementMinor:null,allocations:[]};
  }
  if((v.purpose!=='tool'&&v.purpose!=='shared')||
    (v.expectedReimbursementMinor!==null&&!int(v.expectedReimbursementMinor,0,v.sourceAmountMinor))||
    v.allocations.length<2||v.allocations.length>20)return null;
  const allocations:Part[]=[];
  for(const p of v.allocations){
    if(!record(p)||typeof p.available!=='boolean'||(p.available?!uuid(p.orderId):p.orderId!==null)||
      !int(p.weight,1,10000)||!int(p.amountMinor,0,v.sourceAmountMinor)||
      (p.available&&allocations.some(a=>a.orderId===p.orderId)))return null;
    allocations.push({orderId:p.orderId as string|null,available:p.available,weight:p.weight,amountMinor:p.amountMinor});
  }
  if(allocations.reduce((n,p)=>n+p.amountMinor,0)!==v.sourceAmountMinor)return null;
  return {expenseId,revision:v.revision,action:'save',purpose:v.purpose,sourceAmountMinor:v.sourceAmountMinor,
    sourceSpentOn:v.sourceSpentOn,expectedReimbursementMinor:v.expectedReimbursementMinor,allocations};
}
export function decodeAllocationHistory(raw:unknown,expenseId:string,before:number|null,limit=20):AllocationHistory|null{
  if(!uuid(expenseId)||!record(raw)||raw.version!==1||raw.expenseId!==expenseId||
    typeof raw.sourceActive!=='boolean'||!int(raw.currentRevision,0,max)||typeof raw.effective!=='boolean'||
    (raw.effective&&(!raw.sourceActive||raw.currentRevision===0))||
    raw.changesExpenseTotal!==false||raw.changesLedger!==false||raw.reimbursementConfirmed!==false||
    !Array.isArray(raw.items)||!int(limit,1,50)||raw.items.length>limit||
    (before!==null&&!int(before,1,max)))return null;
  let previous=before??raw.currentRevision+1;
  const items:AllocationHistoryItem[]=[];
  for(const v of raw.items){
    const row=item(v,expenseId);
    if(!row||row.revision>=previous||row.revision>raw.currentRevision)return null;
    items.push(row);previous=row.revision;
  }
  if(before===null){
    if(raw.currentRevision===0&&items.length!==0)return null;
    if(raw.currentRevision>0&&items[0]?.revision!==raw.currentRevision)return null;
    if(raw.effective!==(raw.sourceActive&&items[0]?.action==='save'))return null;
  }
  if(raw.nextBeforeRevision!==null&&(!items.length||items.length!==limit||raw.nextBeforeRevision!==previous||previous<=1))return null;
  return {expenseId,sourceActive:raw.sourceActive,currentRevision:raw.currentRevision,effective:raw.effective,
    items,nextBeforeRevision:raw.nextBeforeRevision as number|null};
}
export type AllocationCancel={action:'cancel';expenseId:string;requestId:string;expectedRevision:number};
export function cancelAllocationCommand(history:AllocationHistory,requestId:string):AllocationCancel|null{
  return history.effective&&history.sourceActive&&uuid(history.expenseId)&&uuid(requestId)&&int(history.currentRevision,1,max-1)
    ?{action:'cancel',expenseId:history.expenseId,requestId,expectedRevision:history.currentRevision}:null;
}
export function confirmsAllocationCancel(raw:unknown,c:AllocationCancel){
  return record(raw)&&raw.version===1&&raw.expenseId===c.expenseId&&raw.revision===c.expectedRevision+1&&
    raw.action==='cancel'&&raw.recorded===true&&raw.changesExpenseTotal===false&&raw.changesLedger===false&&raw.reimbursementConfirmed===false;
}
export type AllocatedReconciliation=ExpenseReconciliationPage&{actualExpenseEntries:string;actualExpenseMinor:string|null};
export function decodeAllocatedReconciliation(raw:unknown,p:ExpensePeriod,after:string|null,limit=30):AllocatedReconciliation|null{
  if(!record(raw)||raw.allocationBasis!=='latest_effective'||raw.expenseEntriesBasis!=='positive_attribution_rows'||
    !count(raw.actualExpenseEntries))return null;
  const base=decodeExpenseReconciliation(raw,p,after,limit);
  if(!base||raw.actualExpenseMinor!==base.totals.expenseMinor||
    BigInt(raw.actualExpenseEntries)>BigInt(base.totals.expenseEntries)||
    (raw.actualExpenseEntries==='0')!==(base.totals.expenseEntries==='0'))return null;
  return {...base,actualExpenseEntries:raw.actualExpenseEntries,actualExpenseMinor:base.totals.expenseMinor};
}
