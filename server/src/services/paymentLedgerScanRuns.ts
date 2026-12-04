import type {Db,Queryable} from '../db/index.ts';
import {bad,conflict,notFound} from '../http/router.ts';
import {validateLedgerScanInput,scanPaymentLedgerPageInTransaction} from './paymentLedgerScan.ts';

const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function checkId(id:string){
  if(typeof id!=='string'||!uuid.test(id))throw bad('invalid_run_id','Некорректный ID запуска');
}
const fields=`id,from_date::text as "fromDate",until_date::text as "untilDate",
  batch_size as "batchSize",state,page_version as "pageVersion",after_payment_id as "afterPaymentId",
  unknown_count::text as "unknownCount",inconsistent_count::text as "inconsistentCount",
  internally_linked_count::text as "internallyLinkedCount"`;
type Run={id:string;fromDate:string;untilDate:string;batchSize:number;state:'pending'|'running'|'exhausted';
  pageVersion:number;afterPaymentId:string|null;unknownCount:string;inconsistentCount:string;internallyLinkedCount:string};
function view(run:Run){
  return {...run,coverage:'partial' as const,dateBasis:'payment_created_at' as const,timezone:'Europe/Moscow',
    bankOutcomeConfirmed:false,automaticResolution:false};
}
async function locked(q:Queryable,id:string){
  const run=await q.one<Run>(`select ${fields} from payment_ledger_scan_runs where id=$1 for update`,[id]);
  if(!run)throw notFound('Запуск сверки не найден');
  return run;
}
/** Caller supplies a stable run ID. An identical create retry never resets progress. */
export async function createPaymentLedgerScanRun(db:Db,id:string,input:{fromDate:string;untilDate:string;batchSize:number}){
  return db.tx(q=>createPaymentLedgerScanRunInTransaction(q,id,input)).then(r=>r.run);
}
export async function createPaymentLedgerScanRunInTransaction(q:Queryable,id:string,input:{fromDate:string;untilDate:string;batchSize:number}){
  checkId(id);
  const {limit}=validateLedgerScanInput({fromDate:input.fromDate,untilDate:input.untilDate,limit:input.batchSize});
    const inserted=await q.one<{id:string}>(`insert into payment_ledger_scan_runs(id,from_date,until_date,batch_size)
      values($1,$2::date,$3::date,$4) on conflict(id) do nothing returning id`,[id,input.fromDate,input.untilDate,limit]);
    const run=await locked(q,id);
    if(run.fromDate!==input.fromDate||run.untilDate!==input.untilDate||run.batchSize!==limit)
      throw conflict('scan_run_parameters_changed','Параметры существующего запуска неизменяемы');
    return {created:!!inserted,run:view(run)};
}
/** Each bounded page and its checkpoint commit together. On lost acknowledgement,
 * retry with the SAME expected version; never silently advance another page.
 * Exhausted means traversal ended, not that every payment is reconciled. */
export async function advancePaymentLedgerScanRun(db:Db,id:string,expectedPageVersion:number){
  return db.tx(q=>advancePaymentLedgerScanRunInTransaction(q,id,expectedPageVersion));
}
export async function advancePaymentLedgerScanRunInTransaction(q:Queryable,id:string,expectedPageVersion:number){
  checkId(id);
  if(!Number.isInteger(expectedPageVersion)||expectedPageVersion<0||expectedPageVersion>2147483646)
    throw bad('invalid_page_version','Некорректная версия страницы');
    const run=await locked(q,id);
    if(run.pageVersion!==expectedPageVersion||run.state==='exhausted')
      return {advanced:false,run:view(run)};
    const page=await scanPaymentLedgerPageInTransaction(q,{fromDate:run.fromDate,untilDate:run.untilDate,
      afterPaymentId:run.afterPaymentId,limit:run.batchSize});
    const next=await q.one<Run>(`update payment_ledger_scan_runs set
      state=$2,page_version=page_version+1,after_payment_id=$3,
      unknown_count=unknown_count+$4::bigint,inconsistent_count=inconsistent_count+$5::bigint,
      internally_linked_count=internally_linked_count+$6::bigint,updated_at=now()
      where id=$1 returning ${fields}`,[id,page.hasMore?'running':'exhausted',page.nextPaymentId,
        page.counts.unknown,page.counts.inconsistent,page.counts.internally_linked]);
    if(!next)throw new Error('scan checkpoint missing');
    return {advanced:true,run:view(next)};
}

export async function readPaymentLedgerScanRunInTransaction(q:Queryable,id:string){
  checkId(id);
  return view(await locked(q,id));
}

export type LedgerScanRegistryFilter='all'|'pending'|'running'|'exhausted';
/** Creation order is immutable; progress updates cannot reorder a page.
 * Each page is a live read, not a frozen list. Newly matching runs or new
 * runs ahead of the cursor may require refreshing the first page. */
export async function listPaymentLedgerScanRunsInTransaction(q:Queryable,filter:LedgerScanRegistryFilter,limit:number,beforeRunId:string|null){
  if(!['all','pending','running','exhausted'].includes(filter))throw bad('invalid_scan_filter','Некорректный статус запуска');
  if(!Number.isInteger(limit)||limit<1||limit>100)throw bad('invalid_scan_limit','Размер страницы от 1 до 100');
  if(beforeRunId!==null){
    checkId(beforeRunId);
    if(!await q.one('select id from payment_ledger_scan_runs where id=$1',[beforeRunId]))
      throw bad('invalid_scan_cursor','Запуск для продолжения списка не найден');
  }
  const rows=await q.query<Run&{createdAt:Date;updatedAt:Date}>(`select ${fields},
    created_at as "createdAt",updated_at as "updatedAt" from payment_ledger_scan_runs
    where ($1='all' or state=$1) and ($2::uuid is null or (created_at,id)<
      (select created_at,id from payment_ledger_scan_runs where id=$2::uuid))
    order by created_at desc,id desc limit $3`,[filter,beforeRunId,limit+1]);
  const items=rows.slice(0,limit).map(row=>{
    const {afterPaymentId:_internalCursor,...summary}=view(row);
    return summary;
  });
  const more=rows.length>limit;
  return {items,hasMore:more,nextRunId:more?items[items.length-1]!.id:null,
    coverage:'partial' as const,bankOutcomeConfirmed:false};
}
