import type {Db,Queryable} from '../db/index.ts';
import type {InterventionObservation} from '../domain/manualInterventionMetrics.ts';
import type {SnapshotScope} from './manualInterventionSnapshot.ts';

// This is internal evidence, not an eligible-operation denominator or a report.
// The real authority provider must prove permanent live platform-owner access,
// global scope (not an organization subset), and exact non-demo session/epoch.
export interface OrderReviewEvidenceRequest {
  actorId:string;sessionHash:string;authorityEpoch:string;scope:SnapshotScope;
}
export interface OrderReviewEvidenceAuthority {
  authorize(q:Queryable,request:OrderReviewEvidenceRequest):Promise<boolean>;
  stillAuthorized(request:OrderReviewEvidenceRequest):Promise<boolean>;
}
export type OrderReviewEvidence =
  | {coverage:'unavailable';events:readonly []}
  | {coverage:'partial';events:readonly InterventionObservation[]};
const unavailable=():OrderReviewEvidence=>({coverage:'unavailable',events:[]});
const MAX_ROWS=2000,MAX_WINDOW_MS=31*86400000;
const token=(v:unknown):v is string=>typeof v==='string'&&v.length>0&&v.length<=160&&v.trim()===v&&!/[\u0000-\u001f\u007f]/u.test(v);
const time=(v:unknown):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=0&&v<=8_640_000_000_000_000;
const uuid=(v:unknown):v is string=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const auditId=(v:unknown):v is string=>typeof v==='string'&&/^[1-9][0-9]{0,18}$/.test(v)&&BigInt(v)<=9223372036854775807n;
const copy=(r:OrderReviewEvidenceRequest):OrderReviewEvidenceRequest=>({...r,scope:{...r.scope}});
type EvidenceRow={event_id:unknown;order_id:unknown;started_ms:unknown;occurred_ms:unknown;audit_action:unknown;review_state:unknown;resolution_action:unknown;actor_present:unknown};
function millis(v:unknown):number|null{
  if(typeof v!=='string'||! /^(0|[1-9][0-9]{0,15})$/.test(v))return null;
  const n=Number(v);return time(n)?n:null;
}
export async function readManualInterventionOrderReviewEvidence(
  db:Db,request:OrderReviewEvidenceRequest,authority:OrderReviewEvidenceAuthority
):Promise<OrderReviewEvidence>{
  if(db.driver!=='pg'||!request||!uuid(request.actorId)||typeof request.sessionHash!=='string'||
    !/^[a-f0-9]{64}$/.test(request.sessionHash)||!token(request.authorityEpoch)||
    !request.scope||!token(request.scope.scopeId)||!time(request.scope.fromMs)||!time(request.scope.toMs)||
    request.scope.fromMs>=request.scope.toMs||request.scope.toMs-request.scope.fromMs>MAX_WINDOW_MS)return unavailable();
  const r=copy(request);
  try{
    const result=await db.tx(async q=>{
      await q.query('set transaction isolation level repeatable read read only');
      await q.query("set local statement_timeout = '5s'");
      if(await authority.authorize(q,copy(r))!==true)return unavailable();
      const rows=await q.query<EvidenceRow>(`
        select a.id::text as event_id,o.id::text as order_id,
          floor(extract(epoch from o.created_at)*1000)::bigint::text as started_ms,
          floor(extract(epoch from a.created_at)*1000)::bigint::text as occurred_ms,
          a.action as audit_action,
          case when a.action='ops.review' then a.data->>'state' end as review_state,
          case when a.action='order.resolve' then a.data->>'action' end as resolution_action,
          (a.actor_id is not null) as actor_present
        from audit_log a join orders o on a.target=o.id::text
        where a.action in ('ops.review','order.resolve')
          and a.created_at >= $1::timestamptz and a.created_at < $2::timestamptz
          and o.created_at >= $1::timestamptz and o.created_at < $2::timestamptz
        order by a.created_at,a.id limit $3
      `,[new Date(r.scope.fromMs).toISOString(),new Date(r.scope.toMs).toISOString(),MAX_ROWS+1]);
      if(!Array.isArray(rows)||rows.length>MAX_ROWS)return unavailable();
      const seen=new Set<string>(),events:InterventionObservation[]=[];
      for(const row of rows){
        const started=millis(row?.started_ms),occurred=millis(row?.occurred_ms);
        if(!row||!auditId(row.event_id)||!uuid(row.order_id)||seen.has(row.event_id)||started===null||occurred===null||
          started<r.scope.fromMs||occurred<started||occurred>=r.scope.toMs||row.actor_present!==true||
          !(row.audit_action==='ops.review'&&typeof row.review_state==='string'&&
            ['open','investigating','resolved'].includes(row.review_state)&&row.resolution_action===null||
            row.audit_action==='order.resolve'&&row.review_state===null&&
            (row.resolution_action==='complete'||row.resolution_action==='cancel')))
          return unavailable();
        seen.add(row.event_id);
        // Review closure and administrative order resolution do not prove successful
        // automation or settled money. Do not count mirrored order_events again.
        // Audit timestamps do not measure staff effort; keep source IDs internal.
        events.push({source:'orders',operationId:row.order_id,eventId:'audit:'+row.event_id,
          occurredAtMs:occurred,reason:row.audit_action==='ops.review'?'manual_review':'exception',result:'unknown',measuredMinutes:null});
      }
      if(await authority.authorize(q,copy(r))!==true)return unavailable();
      return {coverage:'partial',events} as const;
    });
    if(result.coverage!=='partial'||await authority.stillAuthorized(copy(r))!==true)return unavailable();
    return result;
  }catch{return unavailable();}
}
