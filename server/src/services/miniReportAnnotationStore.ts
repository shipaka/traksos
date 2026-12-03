import {createHash} from 'node:crypto';
import {z} from 'zod';
import type {Db, Queryable} from '../db/index.ts';
import {miniAnnotationRequestSchema, planMiniReportAnnotation} from '../domain/miniReportAnnotation.ts';

const id = z.string().uuid().transform(v => v.toLowerCase());
export const principalSchema = z.object({actorId:id, reportOwnerId:id}).strict();
const grantSchema = principalSchema.extend({
  reportId:id, organizationId:id, scope:z.object({
    kind:z.enum(['truck','trailer','order']), id,
  }).strict(), authorityEpoch:z.string().regex(/^[A-Za-z0-9_-]{1,128}$/),
  canAnnotate:z.literal(true),
}).strict();
export type Grant=z.infer<typeof grantSchema>;
export type Target=z.infer<typeof principalSchema> & {reportId:string};
export type ReportRow={owner_id:string; id:string; payload_text:string;
  garage_vehicle_id:string|null; garage_trailer_id:string|null; diagnostic_order_id:string|null};
export interface MiniAnnotationProviders {
  // Trusted composition only. Acquire current principal, membership, scope and
  // credential locks in canonical order BEFORE the report row lock. Retain
  // them through commit. Repeated calls must check live authority, not cache.
  lockedAuthority(q:Queryable, target:Target):Promise<unknown>;
  // Must lock the protected assets, and validate current uploader/association/
  // access epoch and digest. No client-supplied evidence. No external effects.
  lockedPhotos(q:Queryable, target:Target, photoIds:readonly string[],
    reportDigest:string):Promise<unknown>;
}
export type StoreResult={kind:'accepted'; operationId:string}
  | {kind:'invalid'|'unavailable'|'conflict'|'capacity'};
const unavailable=():StoreResult=>({kind:'unavailable'});
export function sameGrant(a:Grant,b:Grant):boolean {
  return a.actorId===b.actorId && a.reportOwnerId===b.reportOwnerId &&
    a.reportId===b.reportId && a.organizationId===b.organizationId &&
    a.scope.kind===b.scope.kind && a.scope.id===b.scope.id &&
    a.authorityEpoch===b.authorityEpoch;
}
export function readGrant(raw:unknown,target:Target):Grant|null {
  const p=grantSchema.safeParse(raw);
  if(!p.success || p.data.actorId!==target.actorId ||
    p.data.reportOwnerId!==target.reportOwnerId || p.data.reportId!==target.reportId)return null;
  return p.data;
}
export function reportDigest(row:ReportRow, grant:Grant):string|null {
  if(row.owner_id!==grant.reportOwnerId || row.id!==grant.reportId ||
    typeof row.payload_text!=='string' || Buffer.byteLength(row.payload_text)>1_000_000)return null;
  const refs=[['truck',row.garage_vehicle_id],['trailer',row.garage_trailer_id],
    ['order',row.diagnostic_order_id]] as const;
  const present=refs.filter(([,v])=>v!==null);
  if(present.length!==1 || present[0][0]!==grant.scope.kind ||
    present[0][1]!==grant.scope.id)return null;
  // Versioned digest over PostgreSQL JSONB text, not client JSON or parsed/
  // reserialized JS. Database upgrades must verify digest continuity.
  return createHash('sha256').update('mini-report-pg-jsonb-v1\0')
    .update(row.payload_text,'utf8').digest('hex');
}
export async function clock(q:Queryable):Promise<number|null>{
  const r=await q.one<{ms:string}>(
    'select floor(extract(epoch from clock_timestamp()) * 1000)::bigint::text as ms');
  if(typeof r?.ms!=='string'||!/^\d{1,15}$/.test(r.ms))return null;
  const n=Number(r.ms);return Number.isSafeInteger(n)?n:null;
}
export async function appendMiniReportAnnotation(db:Db, providers:MiniAnnotationProviders,
  principal:unknown, body:unknown):Promise<StoreResult>{
  const p=principalSchema.safeParse(principal), r=miniAnnotationRequestSchema.safeParse(body);
  if(!p.success||!r.success)return {kind:'invalid'};
  if(db.driver!=='pg')return unavailable();
  const request=r.data, target={...p.data,reportId:request.reportId};
  return db.tx(async(q):Promise<StoreResult>=>{
    const a=readGrant(await providers.lockedAuthority(q,target),target);
    if(!a)return unavailable();
    const row=await q.one<ReportRow>(`select owner_id,id::text as id,payload::text as payload_text,
      garage_vehicle_id::text as garage_vehicle_id,garage_trailer_id::text as garage_trailer_id,
      diagnostic_order_id::text as diagnostic_order_id
      from mini_private_reports where owner_id=$1 and id=$2::uuid for update`,
      [target.reportOwnerId,target.reportId]);
    const digest=row&&reportDigest(row,a);
    if(!digest)return unavailable();
    const rows=await q.query<{event:unknown}>(`select event from mini_report_annotation_events
      where report_owner_id=$1 and report_id=$2::uuid order by operation_id limit 501`,
      [target.reportOwnerId,target.reportId]);
    if(rows.length>500)return unavailable();
    const history=rows.map(v=>v.event);
    // Initial grant and report row remain locked. Re-resolve authority after
    // asset acquisition, and verify exact binding again immediately before write.
    const photos=await providers.lockedPhotos(q,target,request.photoIds,digest);
    const final=readGrant(await providers.lockedAuthority(q,target),target);
    if(!final||!sameGrant(a,final))return unavailable();
    const finalPhotos=await providers.lockedPhotos(q,target,request.photoIds,digest);
    const now=await clock(q);
    if(now===null)return unavailable();
    const authority={...final,reportDigest:digest,now};
    const initial=planMiniReportAnnotation({request,authority,history,historyComplete:true,verifiedPhotos:photos});
    const decision=planMiniReportAnnotation({request,authority,history,historyComplete:true,verifiedPhotos:finalPhotos});
    if(initial.kind!==decision.kind)return unavailable();
    if(decision.kind==='replay')return {kind:'accepted',operationId:decision.operationId};
    if(decision.kind!=='append')return decision;
    // Do not swallow a failed unique insert or DB error. Db.tx rolls back;
    // the caller must retry the exact operation, not invent a fresh ID.
    const inserted=await q.one<{operation_id:string}>(`insert into mini_report_annotation_events
      (report_owner_id,report_id,operation_id,event) values ($1,$2::uuid,$3::uuid,$4::jsonb)
      returning operation_id::text as operation_id`,
      [target.reportOwnerId,target.reportId,request.operationId,JSON.stringify(decision.event)]);
    if(inserted?.operation_id!==request.operationId)throw new Error('mini_annotation_insert_unconfirmed');
    return {kind:'accepted',operationId:request.operationId};
  });
}
