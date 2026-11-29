import type { Db, Queryable } from '../db/index.ts';
import { bad, conflict, forbidden } from '../http/router.ts';

const categories = ['fuel','materials','tolls','parking','other'] as const;
export type ExpenseCategory = typeof categories[number];
export type ExpenseInput = {requestId:string; spentOn:string; category:ExpenseCategory; amountMinor:number; orderId?:string|null};
type ExpenseRow = {id:string; requestId:string; spentOn:string; category:ExpenseCategory; amountMinor:number; orderId:string|null};
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function civilDate(value:unknown):number|null {
  if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(value)||value.startsWith('0000-')) return null;
  const ms=Date.parse(value+'T00:00:00Z');
  return Number.isFinite(ms)&&new Date(ms).toISOString().slice(0,10)===value?ms:null;
}
const actorScope = "status='active' and deleted_at is null and delete_requested_at is null and admin_preview_until is null and ('master'=any(roles) or 'tow'=any(roles))";
const fields = 'id,request_id as "requestId",spent_on::text as "spentOn",category,amount_minor as "amountMinor",order_id as "orderId"';

// Internal foundation: no route until correction and privacy lifecycle are reviewed.
export async function recordPerformerExpense(db:Db,actorId:string,input:ExpenseInput):Promise<ExpenseRow> {
  if (!uuid.test(input.requestId)||civilDate(input.spentOn)===null||
      !categories.includes(input.category)||!Number.isInteger(input.amountMinor)||
      input.amountMinor<1||input.amountMinor>2147483647||
      (input.orderId!=null&&!uuid.test(input.orderId)))
    throw bad('bad_expense','Укажите фактическую дату, категорию и сумму расхода');
  const orderId=input.orderId?.toLowerCase()??null;
  return db.tx(async q=>{
    const actor=await q.one<{today:string}>(`select (now() at time zone 'Europe/Moscow')::date::text as today
      from users where id=$1 and ${actorScope} for update`,[actorId]);
    if(!actor) throw forbidden('Расходы доступны только действующему исполнителю');
    const existing=await q.one<ExpenseRow>(`select ${fields} from performer_expenses where performer_id=$1 and request_id=$2`,[actorId,input.requestId]);
    if(existing){
      if(existing.spentOn!==input.spentOn||existing.category!==input.category||
        existing.amountMinor!==input.amountMinor||existing.orderId!==orderId)
        throw conflict('expense_request_conflict','Этот расход уже записан с другими данными');
      return existing;
    }
    if(input.spentOn>actor.today) throw bad('bad_expense_date','Нельзя записать будущий расход как фактический');
    if(orderId && !await q.one('select id from orders where id=$1 and performer_id=$2 for share',[orderId,actorId]))
      throw forbidden('Заявка недоступна исполнителю');
    return (await q.one<ExpenseRow>(`insert into performer_expenses(performer_id,request_id,order_id,spent_on,category,amount_minor)
      values ($1,$2,$3,$4,$5,$6) returning ${fields}`,
      [actorId,input.requestId,orderId,input.spentOn,input.category,input.amountMinor]))!;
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
       where e.spent_on >= $2::date and e.spent_on < $3::date group by e.category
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
