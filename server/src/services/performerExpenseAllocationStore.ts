import type {Db,Queryable} from '../db/index.ts';
import {bad,conflict,forbidden} from '../http/router.ts';
import {allocateExpenseMinor,validateAllocationInput,type AllocationInput} from './performerExpenseAllocation.ts';

type Save=AllocationInput&{action:'save';requestId:string;expectedRevision:number};
type Cancel={action:'cancel';expenseId:string;requestId:string;expectedRevision:number};
export type AllocationCommand=Save|Cancel;
type Part=ReturnType<typeof allocateExpenseMinor>[number];
type Version={expenseId:string;revision:number;action:'save'|'cancel';purpose:'tool'|'shared'|null;
  sourceAmountMinor:number;sourceSpentOn:string;expectedReimbursementMinor:number|null;allocations:Part[]};
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const scope="status='active' and deleted_at is null and delete_requested_at is null and admin_preview_until is null and ('master'=any(roles) or 'tow'=any(roles))";
const fields='expense_id as "expenseId",revision,action,purpose,source_amount_minor as "sourceAmountMinor",source_spent_on::text as "sourceSpentOn",expected_reimbursement_minor as "expectedReimbursementMinor",allocations';
function normalize(c:AllocationCommand):AllocationCommand{
  if(!c||!uuid.test(c.requestId)||!uuid.test(c.expenseId)||
    !Number.isInteger(c.expectedRevision)||c.expectedRevision<0||c.expectedRevision>=2147483647||
    (c.action!=='save'&&c.action!=='cancel')||(c.action==='cancel'&&c.expectedRevision===0))
    throw bad('bad_expense_allocation','Некорректная команда или версия распределения');
  const ids={requestId:c.requestId.toLowerCase(),expenseId:c.expenseId.toLowerCase(),expectedRevision:c.expectedRevision};
  return c.action==='save'?{...validateAllocationInput(c),...ids,action:'save'}:{...ids,action:'cancel'};
}
function receipt(v:Version){
  // Replay is a receipt of that revision, not a claim that it remains current.
  return {version:1 as const,expenseId:v.expenseId,revision:v.revision,action:v.action,
    recorded:true as const,changesExpenseTotal:false as const,changesLedger:false as const,reimbursementConfirmed:false as const};
}
function same(v:Version,c:AllocationCommand,parts:Part[]){
  return v.expenseId===c.expenseId&&v.revision===c.expectedRevision+1&&v.action===c.action&&
    (c.action==='cancel'||(v.purpose===c.purpose&&v.sourceAmountMinor===c.expectedAmountMinor&&
      v.sourceSpentOn===c.expectedSpentOn&&v.expectedReimbursementMinor===c.expectedReimbursementMinor&&
      v.allocations.length===parts.length&&v.allocations.every((p,i)=>p.orderId===parts[i]!.orderId&&
        p.weight===parts[i]!.weight&&p.amountMinor===parts[i]!.amountMinor)));
}

// Actor lock matches the existing expense mutation order. Corrections/voids
// therefore serialize with attribution changes. Candidate schema only.
export async function writeExpenseAllocation(db:Db,actorId:string,raw:AllocationCommand){
  const c=normalize(raw);
  const parts=c.action==='save'?allocateExpenseMinor(c.expectedAmountMinor,c.targets):[];
  return db.tx(async q=>{
    if(!await q.one(`select id from users where id=$1 and ${scope} for update`,[actorId]))
      throw forbidden('Распределение недоступно');
    const replay=await q.one<Version>(`select ${fields} from performer_expense_allocation_versions where performer_id=$1 and request_id=$2`,[actorId,c.requestId]);
    if(replay){
      if(!same(replay,c,parts))throw conflict('expense_allocation_request_conflict','Идентификатор уже использован для другой команды');
      return receipt(replay);
    }
    const source=await q.one<{amountMinor:number;spentOn:string}>(`select amount_minor as "amountMinor",spent_on::text as "spentOn"
      from performer_expenses where performer_id=$1 and id=$2 and voided_at is null and order_id is null for update`,
      [actorId,c.expenseId]);
    if(!source)throw forbidden('Активный расход без привязки недоступен');
    const current=await q.one<{revision:number;action:Version['action']}>(`select revision,action from performer_expense_allocation_versions
      where performer_id=$1 and expense_id=$2 order by revision desc limit 1`,[actorId,c.expenseId]);
    if((current?.revision??0)!==c.expectedRevision)
      throw conflict('expense_allocation_stale','Распределение изменилось. Обновите историю');
    if(c.action==='cancel'&&current?.action!=='save')
      throw conflict('expense_allocation_inactive','Нет действующего распределения');
    if(c.action==='save'){
      if(source.amountMinor!==c.expectedAmountMinor||source.spentOn!==c.expectedSpentOn)
        throw conflict('expense_allocation_stale','Расход изменился');
      const ids=parts.map(p=>p.orderId);
      const owned=await q.query<{id:string}>(`select id from orders where performer_id=$1 and id=any($2::uuid[]) order by id for share`,[actorId,ids]);
      if(owned.length!==ids.length||owned.some((o,i)=>o.id!==ids[i]))
        throw forbidden('Одна из заявок недоступна');
    }
    const v=await q.one<Version>(`insert into performer_expense_allocation_versions
      (performer_id,expense_id,revision,request_id,action,purpose,source_amount_minor,source_spent_on,expected_reimbursement_minor,allocations)
      values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10::jsonb) returning ${fields}`,
      [actorId,c.expenseId,c.expectedRevision+1,c.requestId,c.action,c.action==='save'?c.purpose:null,
       source.amountMinor,source.spentOn,c.action==='save'?c.expectedReimbursementMinor:null,JSON.stringify(parts)]);
    if(!v)throw new Error('Allocation write did not return a revision');
    return receipt(v);
  });
}

// Read-only recovery is serialized with every existing allocation/expense
// writer by the same actor lock. A missing receipt is NOT proof of failure:
// a delayed request could still arrive after this transaction.
export async function recoverExpenseAllocation(db:Db,actorId:string,raw:AllocationCommand){
  const c=normalize(raw);
  const parts=c.action==='save'?allocateExpenseMinor(c.expectedAmountMinor,c.targets):[];
  return db.tx(async q=>{
    if(!await q.one(`select id from users where id=$1 and ${scope} for update`,[actorId]))
      throw forbidden('Распределение недоступно');
    const base={version:1 as const,requestId:c.requestId,expenseId:c.expenseId,
      expectedRevision:c.expectedRevision,action:c.action,changesExpenseTotal:false as const,
      changesLedger:false as const,reimbursementConfirmed:false as const};
    const stored=await q.one<Version>(`select ${fields} from performer_expense_allocation_versions
      where performer_id=$1 and request_id=$2`,[actorId,c.requestId]);
    if(stored){
      if(!same(stored,c,parts))return {...base,status:'request_conflict' as const,receipt:null};
      return {...base,status:'recorded' as const,receipt:receipt(stored)};
    }
    const source=await q.one<{voided:boolean;revision:number}>(`select e.voided_at is not null as voided,
      coalesce((select max(v.revision) from performer_expense_allocation_versions v
        where v.performer_id=e.performer_id and v.expense_id=e.id),0) as revision
      from performer_expenses e where e.performer_id=$1 and e.id=$2`,[actorId,c.expenseId]);
    // Do not distinguish foreign, missing or purged source. Inactive is
    // terminal only for an existing permanently voided source.
    if(source?.voided===true)return {...base,status:'source_voided' as const,receipt:null};
    if(source&&Number.isInteger(source.revision)&&source.revision>c.expectedRevision)
      return {...base,status:'superseded' as const,receipt:null};
    return {...base,status:'unknown' as const,receipt:null};
  });
}

type HistoryPart=Omit<Part,'orderId'>&{orderId:string|null;available:boolean};
type HistoryVersion=Omit<Version,'allocations'>&{allocations:HistoryPart[]};
export async function readExpenseAllocationHistory(db:Queryable,actorId:string,expenseId:string,beforeRevision:number|null=null,limit=20){
  if(typeof expenseId!=='string'||!uuid.test(expenseId)||
    (beforeRevision!==null&&(!Number.isInteger(beforeRevision)||beforeRevision<1||beforeRevision>2147483647))||
    !Number.isInteger(limit)||limit<1||limit>50)
    throw bad('bad_expense_allocation','Некорректная страница истории');
  const row=await db.one<{sourceActive:boolean;currentRevision:number;currentAction:Version['action']|null;items:HistoryVersion[]}>(`with actor as (
    select id from users where id=$1 and ${scope}
  ), source as (
    select e.id,e.performer_id,(e.voided_at is null and e.order_id is null) active
      from actor a join performer_expenses e on e.performer_id=a.id where e.id=$2
  ), latest as (
    select v.revision,v.action from source s join performer_expense_allocation_versions v
      on v.performer_id=s.performer_id and v.expense_id=s.id order by v.revision desc limit 1
  ), page as (
    select v.* from source s join performer_expense_allocation_versions v
      on v.performer_id=s.performer_id and v.expense_id=s.id
    where ($3::integer is null or v.revision<$3::integer) order by v.revision desc limit $4
  ), projected as (
    select p.expense_id as "expenseId",p.revision,p.action,p.purpose,p.source_amount_minor as "sourceAmountMinor",
      p.source_spent_on::text as "sourceSpentOn",p.expected_reimbursement_minor as "expectedReimbursementMinor",
      coalesce((select jsonb_agg(jsonb_build_object('orderId',o.id,'available',o.id is not null,
        'weight',a.part->'weight','amountMinor',a.part->'amountMinor') order by a.ordinality)
        from jsonb_array_elements(p.allocations) with ordinality a(part,ordinality)
        left join orders o on o.id=(a.part->>'orderId')::uuid and o.performer_id=p.performer_id),'[]'::jsonb) allocations
    from page p
  ) select s.active as "sourceActive",coalesce((select revision from latest),0) as "currentRevision",
    (select action from latest) as "currentAction",
    coalesce((select jsonb_agg(to_jsonb(p) order by p.revision desc) from projected p),'[]'::jsonb) items
    from source s`,[actorId,expenseId.toLowerCase(),beforeRevision,limit+1]);
  if(!row)throw forbidden('История расхода недоступна');
  const items=row.items.slice(0,limit);
  return {version:1 as const,expenseId:expenseId.toLowerCase(),sourceActive:row.sourceActive,
    currentRevision:row.currentRevision,effective:row.sourceActive&&row.currentAction==='save',
    items,nextBeforeRevision:row.items.length>limit?items[items.length-1]!.revision:null,
    changesExpenseTotal:false as const,changesLedger:false as const,reimbursementConfirmed:false as const};
}
