import type {Queryable} from '../db/index.ts';
import {bad,conflict,forbidden} from '../http/router.ts';

export const allocationMaxTargets=20;
export type AllocationTarget={orderId:string;weight:number};
export type AllocationInput={expenseId:string;expectedAmountMinor:number;expectedSpentOn:string;
  purpose:'tool'|'shared';expectedReimbursementMinor:number|null;targets:AllocationTarget[]};
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function date(v:string){
  if(typeof v!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(v)||v.startsWith('0000-'))return false;
  const ms=Date.parse(v+'T00:00:00Z');
  return Number.isFinite(ms)&&new Date(ms).toISOString().slice(0,10)===v;
}
const integer=(n:number,min:number,max:number)=>Number.isInteger(n)&&n>=min&&n<=max;

function normalizeTargets(targets:AllocationTarget[]){
  if(!Array.isArray(targets)||targets.length<2||targets.length>allocationMaxTargets||
    targets.some(t=>!t||typeof t.orderId!=='string'||!uuid.test(t.orderId)||!integer(t.weight,1,10000)))
    throw bad('bad_expense_allocation','Выберите от 2 до 20 разных заявок и корректные веса');
  const normalized=targets.map(t=>({orderId:t.orderId.toLowerCase(),weight:t.weight}));
  if(new Set(normalized.map(t=>t.orderId)).size!==normalized.length)
    throw bad('bad_expense_allocation','Одна заявка не может повторяться');
  return normalized.sort((a,b)=>a.orderId<b.orderId?-1:a.orderId>b.orderId?1:0);
}

// Largest remainder in minor units; stable UUID tie-break independent of input order.
// It is a view of one expense, not additional expense rows.
export function allocateExpenseMinor(amountMinor:number,targets:AllocationTarget[]){
  if(!integer(amountMinor,1,2147483647))throw bad('bad_expense_allocation','Некорректная сумма расхода');
  const ordered=normalizeTargets(targets);
  const totalWeight=ordered.reduce((n,t)=>n+BigInt(t.weight),0n);
  const amount=BigInt(amountMinor);
  const parts=ordered.map(t=>{
    const numerator=amount*BigInt(t.weight);
    return {...t,minor:numerator/totalWeight,remainder:numerator%totalWeight};
  });
  const missing=Number(amount-parts.reduce((n,t)=>n+t.minor,0n));
  const ranked=[...parts].sort((a,b)=>a.remainder===b.remainder?
    (a.orderId<b.orderId?-1:a.orderId>b.orderId?1:0):a.remainder>b.remainder?-1:1);
  for(let i=0;i<missing;i++)ranked[i]!.minor+=1n;
  return parts.map(t=>({orderId:t.orderId,weight:t.weight,amountMinor:Number(t.minor)}));
}

export function validateAllocationInput(input:AllocationInput){
  if(!input||typeof input.expenseId!=='string'||!uuid.test(input.expenseId)||
    !date(input.expectedSpentOn)||!integer(input.expectedAmountMinor,1,2147483647)||
    (input.purpose!=='tool'&&input.purpose!=='shared')||
    (input.expectedReimbursementMinor!==null&&!integer(input.expectedReimbursementMinor,0,input.expectedAmountMinor)))
    throw bad('bad_expense_allocation','Некорректный расход или предполагаемое возмещение');
  return {...input,expenseId:input.expenseId.toLowerCase(),targets:normalizeTargets(input.targets)};
}

export async function previewExpenseAllocation(db:Queryable,actorId:string,raw:AllocationInput){
  const input=validateAllocationInput(raw);
  const targets=input.targets;
  // One snapshot authorizes both the existing source and all currently assigned targets.
  // Never read a caller-provided total as an accounting source or mutate the register.
  const row=await db.one<{amountMinor:number;spentOn:string;eligible:string[]}>(`with actor as (
    select id from users where id=$1 and status='active' and deleted_at is null
      and delete_requested_at is null and admin_preview_until is null
      and ('master'=any(roles) or 'tow'=any(roles))
  ), source as (
    select e.amount_minor as "amountMinor",e.spent_on::text as "spentOn"
    from actor a join performer_expenses e on e.performer_id=a.id
    where e.id=$2 and e.voided_at is null and e.order_id is null
  ), eligible as (
    select o.id from actor a join orders o on o.performer_id=a.id
    where o.id=any($3::uuid[])
  ) select s.*,coalesce((select jsonb_agg(id order by id) from eligible),'[]'::jsonb) eligible
    from source s`,[actorId,input.expenseId.toLowerCase(),targets.map(t=>t.orderId)]);
  if(!row||row.eligible.length!==targets.length||targets.some((t,i)=>row.eligible[i]!==t.orderId))
    throw forbidden('Расход или одна из заявок недоступны');
  if(row.amountMinor!==input.expectedAmountMinor||row.spentOn!==input.expectedSpentOn)
    throw conflict('expense_allocation_stale','Данные расхода изменились. Обновите историю');
  return {version:1 as const,mode:'preview_only' as const,expenseId:input.expenseId.toLowerCase(),
    spentOn:row.spentOn,currency:'RUB' as const,purpose:input.purpose,
    sourceAmountMinor:row.amountMinor,allocations:allocateExpenseMinor(row.amountMinor,targets),
    expectedReimbursementMinor:input.expectedReimbursementMinor,reimbursementConfirmed:false as const,
    changesExpenseTotal:false as const,changesLedger:false as const,saved:false as const};
}
