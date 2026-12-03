import {expenseMinor,type ExpenseItem,type ExpenseOrderOption} from './performerExpenseView.ts';

export type AllocationTarget={orderId:string;weight:number};
export type AllocationRequest={expenseId:string;expectedAmountMinor:number;expectedSpentOn:string;
  purpose:'tool'|'shared';expectedReimbursementMinor:number|null;targets:AllocationTarget[]};
export type AllocationPreview={allocations:(AllocationTarget&{amountMinor:number})[];sourceAmountMinor:number;
  expectedReimbursementMinor:number|null};
const object=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
const uuid=(v:unknown):v is string=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
export function allocationRequest(item:ExpenseItem,purpose:AllocationRequest['purpose'],reimbursement:string,
  targets:AllocationTarget[],options:ExpenseOrderOption[]):AllocationRequest|null{
  const estimate=reimbursement.trim()===''?null:reimbursement.trim()==='0'?0:expenseMinor(reimbursement);
  if(item.voided||item.orderId!==null||item.linkedToOrder!==false||!uuid(item.id)||
    (purpose!=='tool'&&purpose!=='shared')||(reimbursement.trim()!==''&&estimate===null)||
    (estimate!==null&&estimate>item.amountMinor)||targets.length<2||targets.length>20||
    new Set(targets.map(t=>t.orderId)).size!==targets.length||
    targets.some(t=>!uuid(t.orderId)||!options.some(o=>o.id===t.orderId)||!Number.isInteger(t.weight)||t.weight<1||t.weight>10000))return null;
  return {expenseId:item.id,expectedAmountMinor:item.amountMinor,expectedSpentOn:item.spentOn,
    purpose,expectedReimbursementMinor:estimate,targets:targets.map(t=>({...t}))};
}
export function decodeAllocationPreview(raw:unknown,request:AllocationRequest):AllocationPreview|null{
  if(!object(raw)||raw.version!==1||raw.mode!=='preview_only'||raw.expenseId!==request.expenseId||
    raw.spentOn!==request.expectedSpentOn||raw.currency!=='RUB'||raw.purpose!==request.purpose||
    raw.sourceAmountMinor!==request.expectedAmountMinor||raw.expectedReimbursementMinor!==request.expectedReimbursementMinor||
    raw.reimbursementConfirmed!==false||raw.changesExpenseTotal!==false||raw.changesLedger!==false||raw.saved!==false||
    !Array.isArray(raw.allocations)||raw.allocations.length!==request.targets.length)return null;
  const allocations:AllocationPreview['allocations']=[];
  const totalWeight=request.targets.reduce((n,t)=>n+BigInt(t.weight),0n);
  const gross=BigInt(request.expectedAmountMinor);
  const ranked=request.targets.map(t=>{const n=gross*BigInt(t.weight);
    return {...t,base:n/totalWeight,remainder:n%totalWeight};});
  const extras=Number(gross-ranked.reduce((n,t)=>n+t.base,0n));
  ranked.sort((a,b)=>a.remainder===b.remainder?(a.orderId<b.orderId?-1:1):a.remainder>b.remainder?-1:1);
  const expected=new Map(ranked.map((t,i)=>[t.orderId,Number(t.base)+(i<extras?1:0)]));
  for(const a of raw.allocations){
    if(!object(a)||!uuid(a.orderId)||allocations.some(t=>t.orderId===a.orderId))return null;
    const target=request.targets.find(t=>t.orderId===a.orderId);
    if(!target||a.weight!==target.weight||typeof a.amountMinor!=='number'||a.amountMinor!==expected.get(a.orderId))return null;
    allocations.push({orderId:a.orderId,weight:target.weight,amountMinor:a.amountMinor});
  }
  if(allocations.reduce((n,t)=>n+t.amountMinor,0)!==request.expectedAmountMinor)return null;
  return {allocations,sourceAmountMinor:request.expectedAmountMinor,expectedReimbursementMinor:request.expectedReimbursementMinor};
}
