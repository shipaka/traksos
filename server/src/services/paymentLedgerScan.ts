import type {Db,Queryable} from '../db/index.ts';
import {bad} from '../http/router.ts';
import {observePaymentLedgerExceptionInTransaction} from './paymentLedgerExceptions.ts';

const dayMs=86400000;
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function civilDate(value:string){
  if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(value)||value<'1900-01-01'||value>'9999-12-30')
    throw bad('invalid_scan_period','Укажите даты периода');
  const ms=Date.parse(value+'T00:00:00Z');
  if(!Number.isFinite(ms)||new Date(ms).toISOString().slice(0,10)!==value)
    throw bad('invalid_scan_period','Укажите существующие даты');
  return ms;
}

/** Bounded internal observation only. Period refers to payment creation,
 * not settlement date. Independent pages are not a frozen snapshot.
 * A caller must retry the original page after a failure and rescan periods
 * for late changes; the evidence writer is idempotent. */
export type LedgerScanInput={fromDate:string;untilDate:string;afterPaymentId?:string|null;limit?:number};
export function validateLedgerScanInput(input:LedgerScanInput){
  const first=civilDate(input.fromDate),last=civilDate(input.untilDate);
  if(last<=first||last-first>366*dayMs)throw bad('invalid_scan_period','Период от 1 до 366 дней');
  const limit=input.limit??50,cursor=input.afterPaymentId??null;
  if(!Number.isInteger(limit)||limit<1||limit>100)throw bad('invalid_scan_limit','Размер пакета от 1 до 100');
  if(cursor!==null&&(typeof cursor!=='string'||!uuid.test(cursor)))throw bad('invalid_scan_cursor','Некорректный ID платежа');
  return {limit,cursor};
}

export async function scanPaymentLedgerPage(db:Db,input:LedgerScanInput){
  return db.tx(q=>scanPaymentLedgerPageInTransaction(q,input));
}
export async function scanPaymentLedgerPageInTransaction(db:Queryable,input:LedgerScanInput){
  const {limit,cursor}=validateLedgerScanInput(input);
  const candidates=await db.query<{id:string}>(`select id from payments
    where status='captured' and refunded_amount=0
      and created_at>=($1::date::timestamp at time zone 'Europe/Moscow')
      and created_at<($2::date::timestamp at time zone 'Europe/Moscow')
      and ($3::uuid is null or id>$3::uuid)
    order by id limit $4`,[input.fromDate,input.untilDate,cursor,limit+1]);
  const page=candidates.slice(0,limit);
  const counts={unknown:0,inconsistent:0,internally_linked:0};
  for(const item of page){
    const observed=await observePaymentLedgerExceptionInTransaction(db,item.id);
    counts[observed.observation]++;
  }
  const more=candidates.length>limit;
  return {fromDate:input.fromDate,untilDate:input.untilDate,timezone:'Europe/Moscow',
    dateBasis:'payment_created_at' as const,coverage:'partial' as const,
    bankOutcomeConfirmed:false,automaticResolution:false,examined:page.length,counts,
    hasMore:more,nextPaymentId:more?page[page.length-1]!.id:null};
}
