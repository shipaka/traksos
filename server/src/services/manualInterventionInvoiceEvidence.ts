import type {Db,Queryable} from '../db/index.ts';
import type {InterventionObservation} from '../domain/manualInterventionMetrics.ts';
import type {OrderReviewEvidenceRequest} from './manualInterventionOrderReviewEvidence.ts';

// Separate financial authorization is mandatory. General order-review access
// must not implicitly authorize reading invoice evidence.
export interface InvoiceEvidenceAuthority {
  authorizeInvoiceEvidence(q:Queryable,request:OrderReviewEvidenceRequest):Promise<boolean>;
  stillAuthorizedInvoiceEvidence(request:OrderReviewEvidenceRequest):Promise<boolean>;
}
export type InvoiceEvidence =
  | {coverage:'unavailable';events:readonly []}
  | {coverage:'partial';events:readonly InterventionObservation[]};
const unavailable=():InvoiceEvidence=>({coverage:'unavailable',events:[]});
const MAX_ROWS=2000,MAX_WINDOW=31*86400000;
const uuid=(v:unknown):v is string=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const token=(v:unknown):v is string=>typeof v==='string'&&v.length>0&&v.length<=160&&v.trim()===v&&!/[\u0000-\u001f\u007f]/u.test(v);
const time=(v:unknown):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=0&&v<=8_640_000_000_000_000;
const auditId=(v:unknown):v is string=>typeof v==='string'&&/^[1-9][0-9]{0,18}$/.test(v)&&BigInt(v)<=9223372036854775807n;
const copy=(r:OrderReviewEvidenceRequest):OrderReviewEvidenceRequest=>({...r,scope:{...r.scope}});
function millis(v:unknown):number|null{
  if(typeof v!=='string'||!/^(0|[1-9][0-9]{0,15})$/.test(v))return null;
  const n=Number(v);return time(n)?n:null;
}
type EvidenceRow={event_id:unknown;payment_id:unknown;started_ms:unknown;occurred_ms:unknown;
  action:unknown;method:unknown;refund_id:unknown;matched_refund_id:unknown;actor_present:unknown};
export async function readManualInterventionInvoiceEvidence(
  db:Db,request:OrderReviewEvidenceRequest,authority:InvoiceEvidenceAuthority
):Promise<InvoiceEvidence>{
  if(db.driver!=='pg'||!request||!uuid(request.actorId)||typeof request.sessionHash!=='string'||
    !/^[a-f0-9]{64}$/.test(request.sessionHash)||!token(request.authorityEpoch)||
    !request.scope||!token(request.scope.scopeId)||!time(request.scope.fromMs)||!time(request.scope.toMs)||
    request.scope.fromMs>=request.scope.toMs||request.scope.toMs-request.scope.fromMs>MAX_WINDOW)return unavailable();
  const r=copy(request);
  try{
    const result=await db.tx(async q=>{
      await q.query('set transaction isolation level repeatable read read only');
      await q.query("set local statement_timeout = '5s'");
      if(await authority.authorizeInvoiceEvidence(q,copy(r))!==true)return unavailable();
      const rows=await q.query<EvidenceRow>(`
        select a.id::text as event_id,p.id::text as payment_id,
          floor(extract(epoch from p.created_at)*1000)::bigint::text as started_ms,
          floor(extract(epoch from a.created_at)*1000)::bigint::text as occurred_ms,
          a.action,p.method,(a.actor_id is not null) as actor_present,
          case when a.action='payment.invoice_refund_confirmed' then a.data->>'refundId' end as refund_id,
          f.id::text as matched_refund_id
        from audit_log a join payments p on a.target=p.id::text
        left join payment_refund_requests f on a.action='payment.invoice_refund_confirmed'
          and f.payment_id=p.id and f.id::text=a.data->>'refundId'
        where a.action in ('invoice.paid','payment.invoice_refund_confirmed')
          and a.created_at >= $1::timestamptz and a.created_at < $2::timestamptz
          and p.created_at >= $1::timestamptz and p.created_at < $2::timestamptz
        order by a.created_at,a.id limit $3
      `,[new Date(r.scope.fromMs).toISOString(),new Date(r.scope.toMs).toISOString(),MAX_ROWS+1]);
      if(!Array.isArray(rows)||rows.length>MAX_ROWS)return unavailable();
      const seen=new Set<string>(),attestations=new Set<string>(),events:InterventionObservation[]=[];
      for(const row of rows){
        const started=millis(row?.started_ms),occurred=millis(row?.occurred_ms);
        if(!row||!auditId(row.event_id)||!uuid(row.payment_id)||seen.has(row.event_id)||
          started===null||occurred===null||started<r.scope.fromMs||occurred<started||occurred>=r.scope.toMs||
          row.method!=='invoice'||row.actor_present!==true)return unavailable();
        let key:string;
        if(row.action==='invoice.paid'&&row.refund_id===null&&row.matched_refund_id===null)
          key=JSON.stringify(['paid',row.payment_id]);
        else if(row.action==='payment.invoice_refund_confirmed'&&uuid(row.refund_id)&&row.matched_refund_id===row.refund_id)
          key=JSON.stringify(['refund',row.payment_id,row.refund_id]);
        else return unavailable();
        if(attestations.has(key))return unavailable(); // conflicting duplicate canonical attestation
        seen.add(row.event_id);attestations.add(key);
        // An administrative attestation is not independent bank evidence,
        // nor proof of an automation failure or successful recovery.
        events.push({source:'payments',operationId:row.payment_id,eventId:'audit:'+row.event_id,
          occurredAtMs:occurred,reason:'manual_review',result:'unknown',measuredMinutes:null});
      }
      if(await authority.authorizeInvoiceEvidence(q,copy(r))!==true)return unavailable();
      return {coverage:'partial',events} as const;
    });
    if(result.coverage!=='partial'||await authority.stillAuthorizedInvoiceEvidence(copy(r))!==true)return unavailable();
    return result;
  }catch{return unavailable();}
}
