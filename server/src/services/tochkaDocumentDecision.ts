import {createHash} from 'node:crypto';
import type {Db,Queryable} from '../db/index.ts';
import {bad,conflict,forbidden,notFound,type AuthUser} from '../http/router.ts';

export const invoiceReviewDecisions=['investigate','reviewed_local','escalate_bank'] as const;
export type InvoiceReviewDecision=typeof invoiceReviewDecisions[number];
export type DecisionInput={
  requestId:string; evidenceVersion:string; expectedLastDecisionId:string|null; decision:InvoiceReviewDecision;
};
const action='tochka.invoice.review_observation.v1';
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const digest=/^[0-9a-f]{64}$/;
const eventId=/^[1-9][0-9]{0,18}$/;
const MAX_GROUP=200;
const MAX_HISTORY=100;
type EvidenceRow={paymentId:string;status:'sending'|'issued'|'needs_review';version:string;
  orderId:string;amount:string;bankStatus:string|null;bankDocumentId:string|null};
type HistoryRow={id:string;actorId:string|null;createdAt:Date;requestId:string;
  evidenceVersion:string;decision:InvoiceReviewDecision;expectedLastDecisionId:string|null};

async function requireAdmin(q:Queryable,actor:AuthUser){
  // Temporary preview admins must not write enduring financial review decisions.
  const live=await q.one("select id from users where id=$1 and status='active' and deleted_at is null"+
    " and 'admin'=any(roles) and admin_preview_until is null for share",[actor.id]);
  if(!live)throw forbidden();
}
function guard(db:Db,actor:AuthUser,paymentId:string){
  if(actor.status!=='active'||!actor.roles.includes('admin'))throw forbidden();
  if(db.driver!=='pg')throw bad('unsupported_driver','Проверка доступна только в PostgreSQL');
  if(!uuid.test(paymentId))throw bad('invalid_payment_id','Некорректный ID платежа');
}
function validate(input:DecisionInput){
  if(!uuid.test(input.requestId)||!digest.test(input.evidenceVersion)||
    (input.expectedLastDecisionId!==null&&!eventId.test(input.expectedLastDecisionId))||
    !invoiceReviewDecisions.includes(input.decision))
    throw bad('invalid_review_decision','Некорректное решение проверки');
}

export async function evidence(q:Queryable,paymentId:string){
  // Exact local group membership and record versions from one SQL snapshot.
  // Never send amount, bank identifier, buyer INN, or other invoice data to UI.
  const rows=await q.query<EvidenceRow>(`
    select d.payment_id::text as "paymentId",d.status,
      extract(epoch from d.updated_at)::text as version,d.order_id::text as "orderId",
      d.total_kopecks::text as amount,d.bank_payment_status as "bankStatus",d.bank_document_id as "bankDocumentId"
    from tochka_invoice_documents t join tochka_invoice_documents d
      on d.order_id=t.order_id and d.total_kopecks=t.total_kopecks
    where t.payment_id=$1
    order by (d.payment_id=t.payment_id) desc,d.payment_id limit $2`,[paymentId,MAX_GROUP+1]);
  const own=rows.find(r=>r.paymentId===paymentId);
  if(!own)throw notFound('Локальный счёт не найден');
  const reasons:('issuance_unknown'|'issuance_in_progress'|'same_order_amount')[]=[];
  if(own.status==='needs_review')reasons.push('issuance_unknown');
  if(own.status==='sending')reasons.push('issuance_in_progress');
  if(rows.length>1)reasons.push('same_order_amount');
  const groupTruncated=rows.length>MAX_GROUP;
  const evidenceVersion=groupTruncated?null:createHash('sha256')
    .update(JSON.stringify(['tochka-review-evidence-v1',paymentId,
      rows.map(r=>[r.paymentId,r.orderId,r.amount,r.status,r.version,r.bankStatus,r.bankDocumentId])])).digest('hex');
  return {paymentId,reasons,evidenceVersion,groupTruncated};
}
const historySelect=`select id::text as id,actor_id::text as "actorId",created_at as "createdAt",
  data->>'requestId' as "requestId",data->>'evidenceVersion' as "evidenceVersion",
  data->>'decision' as decision,data->>'expectedLastDecisionId' as "expectedLastDecisionId"
  from audit_log where action=$1 and target=$2`;
async function history(q:Queryable,paymentId:string,limit:number){
  return q.query<HistoryRow>(historySelect+' order by id desc limit $3',[action,paymentId,limit]);
}
const publicRow=(r:HistoryRow)=>({id:r.id,actorId:r.actorId,createdAt:r.createdAt,requestId:r.requestId,
  evidenceVersion:r.evidenceVersion,decision:r.decision});
const boundaries={coverage:'partial',automaticResolution:false,settlementConfirmed:false} as const;

export async function readTochkaDecisionHistory(db:Db,actor:AuthUser,paymentId:string,limit=50){
  guard(db,actor,paymentId);
  if(!Number.isInteger(limit)||limit<1||limit>MAX_HISTORY)throw bad('invalid_limit','Лимит от 1 до 100');
  return db.tx(async q=>{
    await requireAdmin(q,actor);
    // Keep history and evidence coherent with cooperating decision writers;
    // changes outside this transaction are checked again at write time.
    const exists=await q.one('select payment_id from tochka_invoice_documents where payment_id=$1 for share',[paymentId]);
    if(!exists)throw notFound('Локальный счёт не найден');
    const current=await evidence(q,paymentId),rows=await history(q,paymentId,limit+1);
    return {...boundaries,...current,latestDecisionId:rows[0]?.id??null,
      history:rows.slice(0,limit).map(publicRow),historyTruncated:rows.length>limit};
  });
}

/** Append a human observation, never close a case, certify a duplicate,
 * modify an invoice, move money or imply verification in the bank. */
export async function recordTochkaDecision(db:Db,actor:AuthUser,paymentId:string,input:DecisionInput){
  guard(db,actor,paymentId);validate(input);
  return db.tx(async q=>{
    await requireAdmin(q,actor);
    // All writers of this audit action serialize on the same canonical row.
    const locked=await q.one('select payment_id from tochka_invoice_documents where payment_id=$1 for update',[paymentId]);
    if(!locked)throw notFound('Локальный счёт не найден');
    const replay=await q.one<HistoryRow>(historySelect+" and data->>'requestId'=$3 order by id desc limit 1",[action,paymentId,input.requestId]);
    if(replay){
      if(replay.actorId!==actor.id||replay.evidenceVersion!==input.evidenceVersion||
        replay.decision!==input.decision||replay.expectedLastDecisionId!==input.expectedLastDecisionId)
        throw conflict('review_request_conflict','Ключ решения уже использован для другого запроса');
      return {...boundaries,decision:publicRow(replay),replayed:true};
    }
    const current=await evidence(q,paymentId);
    if(!current.reasons.length||current.evidenceVersion===null||current.evidenceVersion!==input.evidenceVersion)
      throw conflict('review_evidence_changed','Данные изменились или неполны. Загрузите проверку снова.');
    const latest=(await history(q,paymentId,1))[0]?.id??null;
    if(latest!==input.expectedLastDecisionId)
      throw conflict('review_history_changed','Появилось новое решение. Загрузите историю снова.');
    const saved=await q.one<{id:string;createdAt:Date}>(
      'insert into audit_log(actor_id,action,target,data) values ($1,$2,$3,$4) returning id::text as id,created_at as "createdAt"',
      [actor.id,action,paymentId,{requestId:input.requestId,evidenceVersion:input.evidenceVersion,
        decision:input.decision,expectedLastDecisionId:input.expectedLastDecisionId}]);
    if(!saved)throw Error('Missing audit receipt');
    return {...boundaries,decision:publicRow({...saved,actorId:actor.id,...input}),replayed:false};
  });
}
