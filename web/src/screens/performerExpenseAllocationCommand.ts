import type {AllocationRequest,AllocationPreview} from './performerExpenseAllocationView.ts';
import {decodeAllocationPreview} from './performerExpenseAllocationView.ts';
import type {AllocationHistory,AllocationCancel} from './performerExpenseAllocationHistoryView.ts';

export type AllocationSave=AllocationRequest&{action:'save';requestId:string;expectedRevision:number};
export type AllocationCommand=AllocationSave|AllocationCancel;
const uuid=(v:unknown):v is string=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const object=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
export function allocationCapability(raw:unknown){
  return object(raw)&&raw.enabled===true&&raw.version===1&&raw.mode==='versioned_allocation'&&raw.reimbursementConfirmed===false;
}
export function makeAllocationSave(request:AllocationRequest,preview:AllocationPreview,history:AllocationHistory,requestId:string):AllocationSave|null{
  if(!uuid(requestId)||!uuid(request.expenseId)||history.expenseId!==request.expenseId||!history.sourceActive||
    !Number.isInteger(history.currentRevision)||history.currentRevision<0||history.currentRevision>=2147483647)return null;
  if(!decodeAllocationPreview({version:1,mode:'preview_only',expenseId:request.expenseId,spentOn:request.expectedSpentOn,
    currency:'RUB',purpose:request.purpose,...preview,reimbursementConfirmed:false,changesExpenseTotal:false,changesLedger:false,saved:false},request))return null;
  return {...request,targets:request.targets.map(t=>({...t})),action:'save',requestId,expectedRevision:history.currentRevision};
}
export function confirmsAllocationCommand(raw:unknown,c:AllocationCommand){
  return object(raw)&&raw.version===1&&raw.expenseId===c.expenseId&&raw.revision===c.expectedRevision+1&&
    raw.action===c.action&&raw.recorded===true&&raw.changesExpenseTotal===false&&raw.changesLedger===false&&raw.reimbursementConfirmed===false;
}
type Pending={token:string;scopeKey:string;command:AllocationCommand;busy:boolean};
let pending:Pending|null=null;
export function clearForeignAllocation(token:string|null){
  if(pending&&pending.token!==token)pending=null;
}
export function pendingAllocation(token:string|null){
  clearForeignAllocation(token);return pending;
}
export function retainAllocation(token:string,scopeKey:string,command:AllocationCommand){
  clearForeignAllocation(token);
  if(pending)return false;
  pending={token,scopeKey,command:structuredClone(command),busy:false};return true;
}
export function beginAllocation(token:string,scopeKey:string){
  const entry=pendingAllocation(token);
  if(!entry||entry.scopeKey!==scopeKey||entry.busy)return null;
  entry.busy=true;return entry;
}
export function endAllocation(entry:Pending,confirmed:boolean){
  if(pending!==entry)return;
  entry.busy=false;if(confirmed)pending=null;
}
