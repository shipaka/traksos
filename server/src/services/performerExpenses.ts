import type { Db, Queryable } from '../db/index.ts';
import { bad, conflict, forbidden } from '../http/router.ts';

const categories = ['fuel','materials','tolls','parking','other'] as const;
export type ExpenseCategory = typeof categories[number];
export type ExpenseInput = {requestId:string; spentOn:string; category:ExpenseCategory; amountMinor:number; orderId?:string|null};
type ExpenseRow = {id:string; requestId:string; spentOn:string; category:ExpenseCategory; amountMinor:number; orderId:string|null; voided:boolean; replacesExpenseId:string|null};
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function civilDate(value:unknown):number|null {
  if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(value)||value.startsWith('0000-')) return null;
  const ms=Date.parse(value+'T00:00:00Z');
  return Number.isFinite(ms)&&new Date(ms).toISOString().slice(0,10)===value?ms:null;
}
const actorScope = "status='active' and deleted_at is null and delete_requested_at is null and admin_preview_until is null and ('master'=any(roles) or 'tow'=any(roles))";
const fields = 'id,request_id as "requestId",spent_on::text as "spentOn",category,amount_minor as "amountMinor",order_id as "orderId",voided_at is not null as voided,replaces_expense_id as "replacesExpenseId"';

function normalize(input:ExpenseInput) {
  if (!uuid.test(input.requestId)||civilDate(input.spentOn)===null||
      !categories.includes(input.category)||!Number.isInteger(input.amountMinor)||
      input.amountMinor<1||input.amountMinor>2147483647||
      (input.orderId!=null&&!uuid.test(input.orderId)))
    throw bad('bad_expense','Укажите фактическую дату, категорию и сумму расхода');
  return {...input,requestId:input.requestId.toLowerCase(),orderId:input.orderId?.toLowerCase()??null};
}
async function lockActor(q:Queryable,actorId:string) {
  const actor=await q.one<{today:string}>(`select (now() at time zone 'Europe/Moscow')::date::text as today
    from users where id=$1 and ${actorScope} for update`,[actorId]);
  if(!actor)throw forbidden('Расходы доступны только действующему исполнителю');
  return actor;
}
async function findReplay(q:Queryable,actorId:string,input:ReturnType<typeof normalize>,replaces:string|null) {
  const existing=await q.one<ExpenseRow>(`select ${fields} from performer_expenses where performer_id=$1 and request_id=$2`,[actorId,input.requestId]);
  if(existing&&(existing.spentOn!==input.spentOn||existing.category!==input.category||
    existing.amountMinor!==input.amountMinor||existing.orderId!==input.orderId||existing.replacesExpenseId!==replaces))
    throw conflict('expense_request_conflict','Этот идентификатор уже использован для других данных');
  return existing;
}
async function insertExpense(q:Queryable,actorId:string,input:ReturnType<typeof normalize>,today:string,replaces:string|null) {
  if(input.spentOn>today)throw bad('bad_expense_date','Нельзя записать будущий расход как фактический');
  if(input.orderId&&!await q.one('select id from orders where id=$1 and performer_id=$2 for share',[input.orderId,actorId]))
    throw forbidden('Заявка недоступна исполнителю');
  return (await q.one<ExpenseRow>(`insert into performer_expenses(performer_id,request_id,order_id,spent_on,category,amount_minor,replaces_expense_id)
    values ($1,$2,$3,$4,$5,$6,$7) returning ${fields}`,
    [actorId,input.requestId,input.orderId,input.spentOn,input.category,input.amountMinor,replaces]))!;
}
async function ownExpense(q:Queryable,actorId:string,id:string) {
  const row=await q.one<ExpenseRow>(`select ${fields} from performer_expenses where performer_id=$1 and id=$2 for update`,[actorId,id]);
  if(!row)throw forbidden('Расход недоступен исполнителю');
  return row;
}
// Internal foundation: original amounts are immutable; correction is a replacement,
// not an update to financial ledger. Replays return stored status, never revive voids.
export async function recordPerformerExpense(db:Db,actorId:string,input:ExpenseInput):Promise<ExpenseRow> {
  const normalized=normalize(input);
  return db.tx(async q=>{
    const actor=await lockActor(q,actorId);
    return await findReplay(q,actorId,normalized,null)??await insertExpense(q,actorId,normalized,actor.today,null);
  });
}
export async function correctPerformerExpense(db:Db,actorId:string,id:string,input:ExpenseInput):Promise<ExpenseRow> {
  if(!uuid.test(id))throw bad('bad_expense','Некорректный идентификатор расхода');
  const originalId=id.toLowerCase(),normalized=normalize(input);
  return db.tx(async q=>{
    const actor=await lockActor(q,actorId);
    const original=await ownExpense(q,actorId,originalId);
    const replay=await findReplay(q,actorId,normalized,originalId);
    if(replay)return replay;
    if(original.voided)throw conflict('expense_voided','Расход уже отменён или исправлен');
    const replacement=await insertExpense(q,actorId,normalized,actor.today,originalId);
    await q.query('update performer_expenses set voided_at=now() where performer_id=$1 and id=$2',[actorId,originalId]);
    return replacement;
  });
}
export async function voidPerformerExpense(db:Db,actorId:string,id:string):Promise<ExpenseRow> {
  if(!uuid.test(id))throw bad('bad_expense','Некорректный идентификатор расхода');
  return db.tx(async q=>{
    await lockActor(q,actorId);
    const row=await ownExpense(q,actorId,id);
    if(row.voided){
      if(await q.one('select id from performer_expenses where performer_id=$1 and replaces_expense_id=$2',[actorId,id]))
        throw conflict('expense_replaced','Расход уже исправлен; выберите актуальную запись');
      return row;
    }
    return (await q.one<ExpenseRow>(`update performer_expenses set voided_at=now()
      where performer_id=$1 and id=$2 returning ${fields}`,[actorId,id]))!;
  });
}

export async function performerExpensePeriod(db:Queryable,actorId:string,fromDate:string,untilDate:string) {
  const from=civilDate(fromDate),until=civilDate(untilDate);
  if(from===null||until===null||until<=from||until-from>366*86400000)
    throw bad('bad_finance_period','Укажите корректный период от 1 до 366 календарных дней');
  const row=await db.one<{totalMinor:string|null;entries:string;categories:{category:ExpenseCategory;amountMinor:string;entries:string}[]}>(
    `with actor as (select id from users where id=$1 and ${actorScope}),
     grouped as (
       select e.category,sum(e.amount_minor)::text as "amountMinor",count(*)::text as entries
       from actor a join performer_expenses e on e.performer_id=a.id
       where e.voided_at is null and e.spent_on >= $2::date and e.spent_on < $3::date group by e.category
     ) select (select sum("amountMinor"::numeric)::text from grouped) as "totalMinor",
       coalesce((select sum(entries::numeric)::text from grouped),'0') as entries,
       coalesce((select jsonb_agg(to_jsonb(g) order by g.category) from grouped g),'[]'::jsonb) as categories
       from actor`,[actorId,fromDate,untilDate]);
  if(!row)throw forbidden('Расходы доступны только действующему исполнителю');
  return {fromDate,untilDate,timeZone:'Europe/Moscow' as const,currency:'RUB' as const,...row,
    coverage:row.entries==='0'?'unknown' as const:'self_reported_partial' as const,
    // Missing entries never establish zero expenses or net profit.
    complete:false as const,bankReceiptConfirmed:false as const};
}


export type ExpenseListItem = Omit<ExpenseRow,'requestId'> & { replaced:boolean; linkedToOrder:boolean };
export type ExpenseCursor = { spentOn:string; id:string };

// A page is an owner-scoped current read, not a frozen export. Include voided
// entries so corrections are visible; only the period aggregate counts active
// entries. A cursor only sets a sort boundary, never grants access to a row.
export async function listPerformerExpenses(db:Queryable,actorId:string,fromDate:string,untilDate:string,
  after:ExpenseCursor|null=null,limit=30) {
  const from=civilDate(fromDate),until=civilDate(untilDate);
  if(from===null||until===null||until<=from||until-from>366*86400000||
    !Number.isInteger(limit)||limit<1||limit>50||
    (after!==null&&(civilDate(after.spentOn)===null||!uuid.test(after.id)||
      after.spentOn<fromDate||after.spentOn>=untilDate)))
    throw bad('bad_finance_period','Некорректный период или страница расходов');
  const row=await db.one<{items:ExpenseListItem[]}>(`with actor as (
    select id from users where id=$1 and ${actorScope}
  ), page as (
    select e.id,e.spent_on::text as "spentOn",e.category,e.amount_minor as "amountMinor",
      case when exists(select 1 from orders o where o.id=e.order_id and o.performer_id=a.id)
        then e.order_id else null end as "orderId",e.order_id is not null as "linkedToOrder",
      e.voided_at is not null as voided,
      e.replaces_expense_id as "replacesExpenseId",
      exists(select 1 from performer_expenses next where next.performer_id=e.performer_id
        and next.replaces_expense_id=e.id) as replaced
    from actor a join performer_expenses e on e.performer_id=a.id
    where e.spent_on >= $2::date and e.spent_on < $3::date
      and ($4::date is null or (e.spent_on,e.id)<($4::date,$5::uuid))
    order by e.spent_on desc,e.id desc limit $6
  ) select coalesce((select jsonb_agg(to_jsonb(p) order by p."spentOn" desc,p.id desc) from page p),'[]'::jsonb) as items
    from actor`,[actorId,fromDate,untilDate,after?.spentOn??null,after?.id??null,limit+1]);
  if(!row)throw forbidden('Расходы доступны только действующему исполнителю');
  const items=row.items.slice(0,limit);
  const last=items[items.length-1];
  return {fromDate,untilDate,timeZone:'Europe/Moscow' as const,currency:'RUB' as const,items,
    next:row.items.length>limit&&last?{spentOn:last.spentOn,id:last.id}:null,
    coverage:'self_reported_partial' as const,complete:false as const};
}

export const performerExpenseExportLimit=1000;
export type ExpenseExportRow={spentOn:string;category:ExpenseCategory;amountMinor:number;
  status:'active'|'voided'|'replaced';linkedToOrder:boolean};

// One statement/snapshot, never stitch live pages together. Export only the
// performer's self-reported history, not order identifiers or financial ledger.
export async function exportPerformerExpenses(db:Queryable,actorId:string,fromDate:string,untilDate:string) {
  const from=civilDate(fromDate),until=civilDate(untilDate);
  if(from===null||until===null||until<=from||until-from>366*86400000)
    throw bad('bad_finance_period','Укажите корректный период от 1 до 366 календарных дней');
  const result=await db.one<{items:ExpenseExportRow[]}>(`with actor as (
    select id from users where id=$1 and ${actorScope}
  ), rows as (
    select e.id,e.spent_on::text as "spentOn",e.category,e.amount_minor as "amountMinor",
      case when exists(select 1 from performer_expenses n where n.performer_id=e.performer_id
        and n.replaces_expense_id=e.id) then 'replaced'
        when e.voided_at is not null then 'voided' else 'active' end as status,
      e.order_id is not null as "linkedToOrder"
    from actor a join performer_expenses e on e.performer_id=a.id
    where e.spent_on >= $2::date and e.spent_on < $3::date
    order by e.spent_on desc,e.id desc limit $4
  ) select coalesce((select jsonb_agg(to_jsonb(r)-'id' order by r."spentOn" desc,r.id desc)
    from rows r),'[]'::jsonb) as items from actor`,[actorId,fromDate,untilDate,performerExpenseExportLimit+1]);
  if(!result)throw forbidden('Расходы доступны только действующему исполнителю');
  if(result.items.length>performerExpenseExportLimit)
    throw bad('expense_export_limit','Слишком много записей. Выберите более короткий период');
  const active=result.items.filter(r=>r.status==='active');
  return {version:1 as const,fromDate,untilDate,timeZone:'Europe/Moscow' as const,currency:'RUB' as const,
    coverage:active.length?'self_reported_partial' as const:'unknown' as const,complete:false as const,
    historyTruncated:false as const,totalMinor:active.length?active.reduce((s,r)=>s+BigInt(r.amountMinor),0n).toString():null,
    items:result.items};
}

export type ExpenseOrderOption={id:string;createdOn:string};
export type ExpenseOrderCursor={createdOn:string;id:string};

// The selector is a convenience, never an authorization grant. Orders may
// be reassigned after the read; insertExpense independently checks under lock.
// No customer, address, phone, vehicle or financial fields leave this query.
export async function listExpenseOrderOptions(db:Queryable,actorId:string,fromDate:string,untilDate:string,
  after:ExpenseOrderCursor|null=null,limit=30) {
  const from=civilDate(fromDate),until=civilDate(untilDate);
  if(from===null||until===null||until<=from||until-from>366*86400000||
    !Number.isInteger(limit)||limit<1||limit>50||
    (after!==null&&(civilDate(after.createdOn)===null||!uuid.test(after.id)||
      after.createdOn<fromDate||after.createdOn>=untilDate)))
    throw bad('bad_finance_period','Некорректный период или страница заявок');
  const row=await db.one<{items:ExpenseOrderOption[]}>(`with actor as (
    select id from users where id=$1 and ${actorScope}
  ), eligible as (
    select o.id,(o.created_at at time zone 'Europe/Moscow')::date as created_on
    from actor a join orders o on o.performer_id=a.id
    where o.created_at >= ($2::date::timestamp at time zone 'Europe/Moscow')
      and o.created_at < ($3::date::timestamp at time zone 'Europe/Moscow')
  ), page as (
    select id,created_on::text as "createdOn" from eligible
    where ($4::date is null or (created_on,id)<($4::date,$5::uuid))
    order by created_on desc,id desc limit $6
  ) select coalesce((select jsonb_agg(to_jsonb(p) order by p."createdOn" desc,p.id desc)
    from page p),'[]'::jsonb) as items from actor`,
    [actorId,fromDate,untilDate,after?.createdOn??null,after?.id??null,limit+1]);
  if(!row)throw forbidden('Заявки доступны только действующему исполнителю');
  const items=row.items.slice(0,limit),last=items[items.length-1];
  return {version:1 as const,fromDate,untilDate,timeZone:'Europe/Moscow' as const,items,
    next:row.items.length>limit&&last?{createdOn:last.createdOn,id:last.id}:null};
}
