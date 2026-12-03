import {z} from 'zod';
import type {Db,Queryable} from '../db/index.ts';
import {miniAnnotationEventSchema,type MiniAnnotationEvent} from '../domain/miniReportAnnotation.ts';
import {principalSchema,readGrant,sameGrant,reportDigest,clock,type Grant,type Target,type ReportRow} from './miniReportAnnotationStore.ts';
import {miniPhotoMetadataSchema} from './miniReportProtectedPhoto.ts';

const id=z.string().uuid().transform(v=>v.toLowerCase());
const requestSchema=z.object({reportId:id}).strict();
const EVENT_LIMIT=500,PHOTO_LIMIT=12;
type Status='recorded'|'revoked'|'unavailable';
export interface MiniHistoryItem {
  operationId:string;
  observedAt:number;
  acceptedAt:number;
  comment?:string;
  photos:{photoId:string;status:Status}[];
}
export interface MiniHistoryOptions {
  enabled:boolean;
  sandboxInstance:boolean;
  // Independent history permission; no implicit grant from append or photo
  // read. Lock canonical authority rows before the report row and retain
  // them through commit. Re-evaluate the exact permission on every call.
  lockedHistoryAuthority(q:Queryable,target:Target):Promise<unknown>;
}
type Result={kind:'unavailable'}|{kind:'history';reportId:string;items:MiniHistoryItem[]};
const denied=():Result=>({kind:'unavailable'});
async function grant(q:Queryable,o:MiniHistoryOptions,t:Target):Promise<Grant|null>{
  const raw=await o.lockedHistoryAuthority(q,t);
  if(!raw||typeof raw!=='object'||Array.isArray(raw))return null;
  const {permission,...rest}=raw as Record<string,unknown>;
  if(permission!=='history'||Object.hasOwn(rest,'canAnnotate'))return null;
  return readGrant({...rest,canAnnotate:true},t);
}
function visible(e:MiniAnnotationEvent,a:Grant):boolean{
  return e.actorId===a.actorId&&e.organizationId===a.organizationId&&
    e.scope.kind===a.scope.kind&&e.scope.id===a.scope.id&&e.authorityEpoch===a.authorityEpoch;
}
type EventRow={operation_id:string;event:unknown};
type PhotoRow={id:string;metadata:unknown;state:string;revoked_at:unknown;revoked_by:string|null};
function photoStatus(row:PhotoRow|null,photoId:string,a:Grant,digest:string):Status{
  if(!row||row.id!==photoId)return 'unavailable';
  const m=miniPhotoMetadataSchema.safeParse(row.metadata);
  if(!m.success||m.data.id!==photoId||m.data.reportOwnerId!==a.reportOwnerId||
    m.data.reportId!==a.reportId||m.data.uploadedBy!==a.actorId||
    m.data.organizationId!==a.organizationId||m.data.scope.kind!==a.scope.kind||
    m.data.scope.id!==a.scope.id||m.data.authorityEpoch!==a.authorityEpoch||
    m.data.reportDigest!==digest)return 'unavailable';
  if(row.state==='protected_verified'&&row.revoked_at===null&&row.revoked_by===null)return 'recorded';
  if(row.state==='revoked'&&row.revoked_at!=null&&row.revoked_by===a.actorId)return 'revoked';
  return 'unavailable';
}
// Internal bounded snapshot. "recorded" means metadata state only, NOT
// validated ciphertext, current photo-read permission or download guarantee.
export async function readMiniReportAnnotationHistory(db:Db,o:MiniHistoryOptions,
  principal:unknown,body:unknown):Promise<Result>{
  const p=principalSchema.safeParse(principal),r=requestSchema.safeParse(body);
  if(db.driver!=='pg'||!o.enabled||o.sandboxInstance||!p.success||!r.success||
    p.data.actorId!==p.data.reportOwnerId)return denied();
  const t={...p.data,reportId:r.data.reportId};
  return db.tx(async(q):Promise<Result>=>{
    const a=await grant(q,o,t);if(!a)return denied();
    const report=await q.one<ReportRow>(`select owner_id,id::text as id,payload::text as payload_text,
      garage_vehicle_id::text as garage_vehicle_id,garage_trailer_id::text as garage_trailer_id,
      diagnostic_order_id::text as diagnostic_order_id
      from mini_private_reports where owner_id=$1 and id=$2::uuid for update`,[t.reportOwnerId,t.reportId]);
    const digest=report&&reportDigest(report,a);if(!digest)return denied();
    const rows=await q.query<EventRow>(`select operation_id::text as operation_id,event
      from mini_report_annotation_events where report_owner_id=$1 and report_id=$2::uuid
      order by operation_id limit 501`,[t.reportOwnerId,t.reportId]);
    if(rows.length>EVENT_LIMIT)return denied();
    const now=await clock(q);if(now===null)return denied();
    const ids=new Set<string>(),events:MiniAnnotationEvent[]=[];
    for(const row of rows){
      const parsed=miniAnnotationEventSchema.safeParse(row.event);if(!parsed.success)return denied();
      const e=parsed.data;
      if(row.operation_id!==e.operationId||ids.has(e.operationId)||
        e.reportOwnerId!==t.reportOwnerId||e.reportId!==t.reportId||e.reportDigest!==digest||
        e.observedAt>e.acceptedAt||e.acceptedAt>now||(!e.comment&&!e.photoIds.length)||
        new Set(e.photoIds).size!==e.photoIds.length)return denied();
      ids.add(e.operationId);
      if(visible(e,a))events.push(e);
    }
    const photoIds=[...new Set(events.flatMap(e=>e.photoIds))].sort();
    if(photoIds.length>PHOTO_LIMIT)return denied();
    const states=new Map<string,Status>();
    for(const photoId of photoIds){
      // Do not fetch ciphertext, keys, or file URLs in history.
      const photo=await q.one<PhotoRow>(`select id::text as id,metadata,state,revoked_at,
        revoked_by::text as revoked_by from mini_report_protected_photos
        where report_owner_id=$1 and report_id=$2::uuid and id=$3::uuid for update`,
        [t.reportOwnerId,t.reportId,photoId]);
      states.set(photoId,photoStatus(photo,photoId,a,digest));
    }
    const final=await grant(q,o,t);if(!final||!sameGrant(a,final))return denied();
    events.sort((x,y)=>x.acceptedAt-y.acceptedAt||
      (x.operationId<y.operationId?-1:x.operationId>y.operationId?1:0));
    return {kind:'history',reportId:t.reportId,items:events.map(e=>({
      operationId:e.operationId,observedAt:e.observedAt,acceptedAt:e.acceptedAt,
      ...(e.comment===undefined?{}:{comment:e.comment}),
      photos:e.photoIds.map(photoId=>({photoId,status:states.get(photoId)??'unavailable'})),
    }))};
  });
}
