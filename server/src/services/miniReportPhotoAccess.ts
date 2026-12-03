import {z} from 'zod';
import type {Db,Queryable} from '../db/index.ts';
import {principalSchema,readGrant,sameGrant,reportDigest,type Grant,type Target,type ReportRow} from './miniReportAnnotationStore.ts';
import {miniPhotoMetadataSchema,openMiniReportPhoto,type MiniPhotoKeyring} from './miniReportProtectedPhoto.ts';

const id=z.string().uuid().transform(v=>v.toLowerCase());
const requestSchema=z.object({reportId:id,photoId:id}).strict();
type Action='read'|'revoke';
type PhotoRow={metadata:unknown;iv:Buffer;tag:Buffer;ciphertext:Buffer;
  state:string;revoked_at:unknown;revoked_by:string|null};
export interface MiniPhotoAccessOptions {
  enabled:boolean;
  sandboxInstance:boolean;
  keys:MiniPhotoKeyring;
  // Independent approved permission, not the existing canAnnotate grant.
  // Provider must lock canonical user, credential, asset and epoch records
  // before the report lock; retain locks through commit and recheck live.
  lockedPhotoAuthority(q:Queryable,target:Target,action:Action):Promise<unknown>;
}
type Denied={kind:'unavailable'};
type ReadResult=Denied|{kind:'file';mediaType:string;bytes:Buffer};
type RevokeResult=Denied|{kind:'revoked';photoId:string};
const denied=():Denied=>({kind:'unavailable'});
async function grant(options:MiniPhotoAccessOptions,q:Queryable,target:Target,action:Action):Promise<Grant|null>{
  const raw=await options.lockedPhotoAuthority(q,target,action);
  if(!raw||typeof raw!=='object'||Array.isArray(raw))return null;
  const {permission,...rest}=raw as Record<string,unknown>;
  if(permission!==action||Object.hasOwn(rest,'canAnnotate'))return null;
  // Reuse structural binding validation only. This local flag is not an
  // annotation grant and must never be returned to the caller.
  return readGrant({...rest,canAnnotate:true},target);
}
function input(db:Db,options:MiniPhotoAccessOptions,principal:unknown,body:unknown){
  if(db.driver!=='pg'||!options.enabled||options.sandboxInstance)return null;
  const p=principalSchema.safeParse(principal),r=requestSchema.safeParse(body);
  if(!p.success||!r.success||p.data.actorId!==p.data.reportOwnerId)return null;
  return {target:{...p.data,reportId:r.data.reportId},photoId:r.data.photoId};
}
async function lockedPhoto(q:Queryable,options:MiniPhotoAccessOptions,target:Target,photoId:string,action:Action){
  const a=await grant(options,q,target,action);
  if(!a)return null;
  const report=await q.one<ReportRow>(`select owner_id,id::text as id,payload::text as payload_text,
    garage_vehicle_id::text as garage_vehicle_id,garage_trailer_id::text as garage_trailer_id,
    diagnostic_order_id::text as diagnostic_order_id
    from mini_private_reports where owner_id=$1 and id=$2::uuid for update`,
    [target.reportOwnerId,target.reportId]);
  const digest=report&&reportDigest(report,a);
  if(!digest)return null;
  const row=await q.one<PhotoRow>(`select metadata,iv,tag,ciphertext,state,revoked_at,revoked_by::text as revoked_by
    from mini_report_protected_photos where report_owner_id=$1 and report_id=$2::uuid
    and id=$3::uuid for update`,[target.reportOwnerId,target.reportId,photoId]);
  if(!row)return null;
  const m=miniPhotoMetadataSchema.safeParse(row.metadata);
  if(!m.success||m.data.id!==photoId||m.data.reportOwnerId!==a.reportOwnerId||
    m.data.reportId!==a.reportId||m.data.uploadedBy!==a.actorId||
    m.data.organizationId!==a.organizationId||m.data.scope.kind!==a.scope.kind||
    m.data.scope.id!==a.scope.id||m.data.authorityEpoch!==a.authorityEpoch||
    m.data.reportDigest!==digest)return null;
  if(row.state==='protected_verified'){
    if(row.revoked_at!==null||row.revoked_by!==null)return null;
  }else if(row.state==='revoked'){
    if(action==='read'||row.revoked_at==null||row.revoked_by!==a.actorId)return null;
  }else return null;
  return {a,row,metadata:m.data};
}
// Internal byte retrieval only. No public object URL, cache or HTTP route.
// Owner/uploader can preview their own current-epoch upload; this does not
// imply permission for readers of a shared diagnostic report.
export async function readMiniReportPhoto(db:Db,options:MiniPhotoAccessOptions,
  principal:unknown,body:unknown):Promise<ReadResult>{
  const i=input(db,options,principal,body);
  if(!i)return denied();
  let pending:Buffer|undefined;
  try{
    const result=await db.tx(async(q):Promise<ReadResult>=>{
      pending?.fill(0);pending=undefined; // Db.tx may retry.
      const photo=await lockedPhoto(q,options,i.target,i.photoId,'read');
      if(!photo)return denied();
      const bytes=openMiniReportPhoto(photo.row,options.keys);
      if(!bytes)return denied();
      pending=bytes;
      const final=await grant(options,q,i.target,'read');
      if(!final||!sameGrant(photo.a,final)){bytes.fill(0);pending=undefined;return denied();}
      return {kind:'file',mediaType:photo.metadata.mediaType,bytes};
    });
    if(result.kind==='file')pending=undefined; // ownership passes to trusted caller after commit
    return result;
  }finally{pending?.fill(0);}
}
// Logical one-way revocation, not physical erasure. Same exact authorized
// retry is acknowledged; no old report or annotation event is modified.
export async function revokeMiniReportPhoto(db:Db,options:MiniPhotoAccessOptions,
  principal:unknown,body:unknown):Promise<RevokeResult>{
  const i=input(db,options,principal,body);
  if(!i)return denied();
  return db.tx(async(q):Promise<RevokeResult>=>{
    const photo=await lockedPhoto(q,options,i.target,i.photoId,'revoke');
    if(!photo)return denied();
    const verified=openMiniReportPhoto(photo.row,options.keys);
    if(!verified)return denied();
    verified.fill(0);
    const final=await grant(options,q,i.target,'revoke');
    if(!final||!sameGrant(photo.a,final))return denied();
    if(photo.row.state==='revoked')return {kind:'revoked',photoId:i.photoId};
    const updated=await q.one<{id:string}>(`update mini_report_protected_photos
      set state='revoked',revoked_at=clock_timestamp(),revoked_by=$4::uuid
      where report_owner_id=$1 and report_id=$2::uuid and id=$3::uuid
      and state='protected_verified' returning id::text as id`,
      [i.target.reportOwnerId,i.target.reportId,i.photoId,i.target.actorId]);
    if(updated?.id!==i.photoId)throw new Error('mini_photo_revoke_unconfirmed');
    return {kind:'revoked',photoId:i.photoId};
  });
}
