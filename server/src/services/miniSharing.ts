import {randomUUID} from 'node:crypto';
import {z} from 'zod';
import {miniDiagnosticEvidence,validOfflineEvidence,faultCodeKey} from '../domain/miniDiagnosticEvidence.ts';
import type {Db} from '../db/index.ts';
import {bad,conflict,forbidden,notFound,parse,type Router,type AuthedCtx} from '../http/router.ts';

export const shareSelection=z.object({indices:z.array(z.number().int().min(0).max(2047)).min(1).max(100),includeFaults:z.boolean().optional()}).strict()
  .refine(v=>new Set(v.indices).size===v.indices.length,'Duplicate detail indices');
type PrivatePayload={observedAt:number,vehicle:string,maker:string,model:string,blockLabel:string,part:string,format:string,outcome:string,kind:string,details:string[],diagnosticEvidence?:unknown};
// Explicit allowlist. No source account, key, location, identifiers or raw capture.
export function sharedSummary(p:PrivatePayload,indices:number[],includeFaults=false){
  if(!Array.isArray(p.details)||indices.some(i=>i<0||i>=p.details.length||typeof p.details[i]!=='string'))throw bad('mini_share_indices');
  const decoded=includeFaults?miniDiagnosticEvidence.safeParse(p.diagnosticEvidence):null;
  if(includeFaults&&(!decoded?.success||!validOfflineEvidence(decoded.data,p.observedAt,p.format)))throw bad('mini_share_faults');
  const faults=decoded?.success?decoded.data.events.flatMap(e=>e.kind==='READ'?e.faults.map(f=>({code:faultCodeKey(f.code),status:f.status,ecuOccurrence:f.ecuOccurrence??null})):[]):undefined;
  const summary={observedAt:p.observedAt,vehicle:p.vehicle,maker:p.maker,model:p.model,blockLabel:p.blockLabel,
    part:p.part,format:p.format,outcome:p.outcome,kind:p.kind,details:indices.map(i=>p.details[i]),...(includeFaults?{faults,source:'MANUAL_IMPORT'}:{})};
  if(Buffer.byteLength(JSON.stringify(summary),'utf8')>100000)throw bad('mini_share_size');
  return summary;
}
// The recipient and asset are derived exclusively from the associated order.
export function sharedAsset(vehicle:string,order:{vehicle_id:string|null,garage_trailer_id:string|null}){
  return {vehicleId:vehicle==='TRUCK'?order.vehicle_id:null,trailerId:vehicle==='TRAILER'?order.garage_trailer_id:null};
}
export function registerMiniSharing(r:Router,db:Db,enabled:()=>boolean){
  r.post('/api/me/mini-reports/:id/share',true,async(c:AuthedCtx)=>{
    if(!enabled())throw forbidden();
    if(!c.user.roles.includes('master'))throw forbidden();
    const id=parse(z.string().uuid(),c.params.id),selection=parse(shareSelection,c.body);
    return db.tx(async(q)=>{
      const report=await q.one<{payload:PrivatePayload,diagnostic_order_id:string|null}>(
        'select payload,diagnostic_order_id from mini_private_reports where owner_id=$1 and id=$2 for update',[c.user.id,id]);
      if(!report?.diagnostic_order_id)throw notFound('Нет связанного отчёта');
      const order=await q.one<{id:string,client_id:string,vehicle_id:string|null,garage_trailer_id:string|null}>(`select o.id,o.client_id,o.vehicle_id,o.garage_trailer_id from orders o
        join users u on u.id=o.client_id where o.id::text=$1 and o.performer_id::text=$2
        and u.status='active' and u.deleted_at is null
        and o.status in ('accepted','en_route','arrived','working','awaiting_confirmation','completed')
        for share of o`,[report.diagnostic_order_id,c.user.id]);
      if(!order||order.client_id===c.user.id)throw forbidden('Заявка недоступна');
      const summary=sharedSummary(report.payload,selection.indices,selection.includeFaults===true);
      const asset=sharedAsset(report.payload.vehicle,order);
      // A stale or inconsistent order reference must not disclose another owner's asset.
      if(asset.vehicleId&&!await q.one('select id from vehicles where owner_id::text=$1 and id::text=$2',[order.client_id,asset.vehicleId]))asset.vehicleId=null;
      if(asset.trailerId&&!await q.one('select id from garage_trailers where owner_id=$1 and id=$2',[order.client_id,asset.trailerId]))asset.trailerId=null;
      const old=await q.one<{id:string,same:boolean}>(`select id,(recipient_id=$3 and order_id=$4 and summary=$5::jsonb) as same
        from mini_shared_reports where sender_id=$1 and report_id=$2`,[c.user.id,id,order.client_id,order.id,JSON.stringify(summary)]);
      if(old){if(!old.same)throw conflict('mini_share_exists','Сначала отзовите прежнюю сводку');return {id:old.id};}
      const saved=await q.one<{id:string}>(`insert into mini_shared_reports(id,sender_id,report_id,recipient_id,order_id,vehicle_id,summary,trailer_id)
        values($1,$2,$3,$4,$5,$6,$7::jsonb,$8) returning id`,
        [randomUUID(),c.user.id,id,order.client_id,order.id,asset.vehicleId,JSON.stringify(summary),asset.trailerId]);
      await q.query('insert into audit_log(actor_id,action,target,data) values($1,$2,$3,$4)',[c.user.id,'mini.report.shared',order.id,{shareId:saved!.id}]);
      return saved;
    });
  });
  r.get('/api/me/mini-shared-reports',true,async(c:AuthedCtx)=>{
    const at=c.query.get('beforeAt'),id=c.query.get('beforeId');
    if((at===null)!==(id===null))throw bad('mini_cursor');
    const before=at===null?null:parse(z.string().datetime({offset:true}),at);
    const beforeId=id===null?null:parse(z.string().uuid(),id);
    const vehicleId=c.query.has('vehicleId')?parse(z.string().uuid(),c.query.get('vehicleId')):null;
    const trailerId=c.query.has('trailerId')?parse(z.string().uuid(),c.query.get('trailerId')):null;
    if(vehicleId&&trailerId)throw bad('mini_filter');
    const rows=await db.query<{id:string,shared_at:Date|string,cursor_at:string,summary:unknown,order_id:string}>(
      `select s.id,s.shared_at,to_char(s.shared_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as cursor_at,s.summary,s.order_id from mini_shared_reports s
        join orders o on o.id::text=s.order_id and o.client_id::text=s.recipient_id
        where s.recipient_id=$1 and ($4::text is null or (s.vehicle_id=$4 and exists
          (select 1 from vehicles v where v.id::text=$4 and v.owner_id::text=$1)))
        and ($5::uuid is null or (s.trailer_id=$5 and o.garage_trailer_id=$5 and exists
          (select 1 from garage_trailers t where t.id=$5 and t.owner_id=$1)))
        and ($2::timestamptz is null or (s.shared_at,s.id)<($2::timestamptz,$3::uuid))
        order by s.shared_at desc,s.id desc limit 21`,[c.user.id,before,beforeId,vehicleId,trailerId]);
    const page=rows.slice(0,20),last=page.at(-1);
    const items=page.map(({cursor_at,...item})=>item);
    return {items,next:rows.length>20&&last?{beforeAt:last.cursor_at,beforeId:last.id}:null};
  });
  r.delete('/api/me/mini-reports/:id/share',true,async(c:AuthedCtx)=>{
    const id=parse(z.string().uuid(),c.params.id);
    await db.query('delete from mini_shared_reports where sender_id=$1 and report_id=$2',[c.user.id,id]);
    return {ok:true};
  });
  r.delete('/api/me/mini-shared-reports/:id',true,async(c:AuthedCtx)=>{
    const id=parse(z.string().uuid(),c.params.id);
    await db.query('delete from mini_shared_reports where recipient_id=$1 and id=$2',[c.user.id,id]);
    return {ok:true};
  });
}
