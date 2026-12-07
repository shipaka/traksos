import type {Db,Queryable} from '../db/index.ts';
import {bad,forbidden,notFound,type AuthUser} from '../http/router.ts';

const MAX_ROWS=200;
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function bounded(limit:number){
  if(!Number.isInteger(limit)||limit<1||limit>MAX_ROWS)throw bad('invalid_limit','Лимит от 1 до 200');
  return limit;
}
async function admin(q:Queryable,actor:AuthUser){
  if(actor.status!=='active'||!actor.roles.includes('admin'))throw forbidden();
  const live=await q.one(`select id from users where id=$1 and status='active' and deleted_at is null
    and 'admin'=any(roles) and (admin_preview_until is null or admin_preview_until>now()) for share`,[actor.id]);
  if(!live)throw forbidden();
}
const scope={source:'internal_ledger_observation',bankOutcomeConfirmed:false,automaticResolution:false} as const;
type CaseRow={paymentId:string;firstSeenAt:Date;lastSeenAt:Date;distinctEvidence:string};
const cases=`select c.payment_id as "paymentId",c.first_seen_at as "firstSeenAt",
  c.last_seen_at as "lastSeenAt",
  (select count(*)::text from payment_ledger_exception_evidence e where e.payment_id=c.payment_id) as "distinctEvidence"
  from payment_ledger_exception_cases c`;

/** Historical evidence only; not a current discrepancy balance or complete
 * list of financial obligations. No customer data or provider credentials. */
export async function listPaymentLedgerExceptions(db:Db,actor:AuthUser,limit=100){
  bounded(limit);
  return db.tx(async q=>{
    await admin(q,actor);
    const rows=await q.query<CaseRow>(cases+' order by c.last_seen_at desc,c.payment_id limit $1',[limit+1]);
    return {...scope,items:rows.slice(0,limit),truncated:rows.length>limit};
  });
}

export async function paymentLedgerExceptionDetail(db:Db,actor:AuthUser,paymentId:string,limit=100){
  bounded(limit);
  if(!uuid.test(paymentId))throw bad('invalid_payment_id','Некорректный ID платежа');
  return db.tx(async q=>{
    await admin(q,actor);
    // Keep case and evidence in one SQL statement snapshot even during a
    // concurrent observation; no inferred resolution or current balance.
    const row=await q.one<CaseRow&{evidence:unknown[]}>(`select c.payment_id as "paymentId",
      c.first_seen_at as "firstSeenAt",c.last_seen_at as "lastSeenAt",
      (select count(*)::text from payment_ledger_exception_evidence e where e.payment_id=c.payment_id) as "distinctEvidence",
      (select coalesce(jsonb_agg(to_jsonb(s) order by s."lastSeenAt" desc,s.id desc),'[]'::jsonb)
       from (select e.id::text as id,e.reason,
          nullif(e.gross_recorded_minor,'') as "grossRecordedMinor",
          nullif(e.linked_balance_minor,'') as "linkedBalanceMinor",
          e.first_seen_at as "firstSeenAt",e.last_seen_at as "lastSeenAt"
        from payment_ledger_exception_evidence e where e.payment_id=c.payment_id
        order by e.last_seen_at desc,e.id desc limit $2) s) as evidence
      from payment_ledger_exception_cases c where c.payment_id=$1`,[paymentId,limit+1]);
    if(!row)throw notFound('Случай сверки не найден');
    return {...scope,...row,evidence:row.evidence.slice(0,limit),truncated:row.evidence.length>limit};
  });
}
