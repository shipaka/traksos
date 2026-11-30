import type {Db} from '../db/index.ts';
import {bad,forbidden,type AuthUser} from '../http/router.ts';

const MAX_ROWS=200;
type LocalInvoiceRow={
  paymentId:string;orderId:string;createdAt:Date|string;status:string;
  sameOrderAmountCount:string;observedAt:Date|string;
};

export function projectLocalInvoiceReview(rows:readonly LocalInvoiceRow[],limit:number){
  const items=rows.slice(0,limit).map(r=>{
    const reasons:('issuance_unknown'|'issuance_in_progress'|'same_order_amount')[]=[];
    if(r.status==='needs_review')reasons.push('issuance_unknown');
    if(r.status==='sending')reasons.push('issuance_in_progress');
    if(BigInt(r.sameOrderAmountCount)>1n)reasons.push('same_order_amount');
    return {paymentId:r.paymentId,orderId:r.orderId,createdAt:r.createdAt,reasons};
  });
  return {
    source:'tochka_local_invoice_journal' as const,
    coverage:'partial' as const, // not the bank's invoice inventory
    localListTruncated:rows.length>limit,items,
    confirmedDuplicate:false as const,settlementConfirmed:false as const,
    automaticResolution:false as const,
  };
}

/** Internal read-only administrator service. Local rows have unique invoice
 * numbers and bank IDs; same order and amount can legitimately recur.
 * No assumed legal issuer, bank issue date, or inferred money settlement.
 * Sending means in flight or stale, not necessarily failed; never retry here.
 */
export async function readTochkaDocumentReview(db:Db,actor:AuthUser,limit=100){
  if(!Number.isInteger(limit)||limit<1||limit>MAX_ROWS)throw bad('invalid_limit','Лимит от 1 до 200');
  if(actor.status!=='active'||!actor.roles.includes('admin'))throw forbidden();
  if(db.driver!=='pg')throw bad('unsupported_driver','Проверка доступна только в PostgreSQL');
  return db.tx(async q=>{
    const live=await q.one(
      "select id from users where id=$1 and status='active' and deleted_at is null"+
      " and 'admin'=any(roles) and (admin_preview_until is null or admin_preview_until>now()) for share",[actor.id]);
    if(!live)throw forbidden();
    // One statement snapshot, count over all local records before the output
    // limit, so a matching row outside the response page is still detected.
    const rows=await q.query<LocalInvoiceRow>(`
      select payment_id::text as "paymentId",order_id::text as "orderId",
        created_at as "createdAt",status,matching::text as "sameOrderAmountCount",
        statement_timestamp() as "observedAt"
      from (
        select payment_id,order_id,created_at,status,
          count(*) over(partition by order_id,total_kopecks) as matching
        from tochka_invoice_documents
      ) evidence
      where status in ('needs_review','sending') or matching>1
      order by case when status='needs_review' then 0 when status='sending' then 1 else 2 end,
        created_at,payment_id limit $1`,[limit+1]);
    return projectLocalInvoiceReview(rows,limit);
  });
}
