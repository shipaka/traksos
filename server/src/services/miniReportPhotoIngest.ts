import {z} from 'zod';
import type {Db} from '../db/index.ts';
import {principalSchema,readGrant,sameGrant,reportDigest,type ReportRow,type MiniAnnotationProviders} from './miniReportAnnotationStore.ts';
import {sealMiniReportPhoto,openMiniReportPhoto,miniPhotoMetadataSchema,
  type MiniPhotoKeyring,type MiniPhotoEnvelope} from './miniReportProtectedPhoto.ts';

const id=z.string().uuid().transform(v=>v.toLowerCase());
const requestSchema=z.object({reportId:id,photoId:id,
  mediaType:z.enum(['image/jpeg','image/png','image/webp'])}).strict();
const MAX_BYTES=1_400_000;
// Provisional hard caps, inclusive of revoked rows. No automatic eviction.
const REPORT_LIMIT=12, OWNER_LIMIT=200;
type StoredRow={metadata:unknown;iv:Buffer;tag:Buffer;ciphertext:Buffer;state:string};
type UploadResult={kind:'accepted';photoId:string}
  | {kind:'invalid'|'unavailable'|'capacity'|'conflict'};
type PhotoMeta=MiniPhotoEnvelope['metadata'];
export interface MiniPhotoIngestOptions {
  enabled:boolean;
  sandboxInstance:boolean;
  keyVersion:string;
  keys:MiniPhotoKeyring;
  // Must hold the canonical report-owner user lock across the transaction,
  // even when different reports are uploaded concurrently.
  lockedAuthority:MiniAnnotationProviders['lockedAuthority'];
}
function sameUpload(a:PhotoMeta,b:PhotoMeta):boolean {
  return a.id===b.id&&a.reportOwnerId===b.reportOwnerId&&a.reportId===b.reportId&&
    a.uploadedBy===b.uploadedBy&&a.organizationId===b.organizationId&&
    a.scope.kind===b.scope.kind&&a.scope.id===b.scope.id&&
    a.authorityEpoch===b.authorityEpoch&&a.reportDigest===b.reportDigest&&
    a.mediaType===b.mediaType&&a.sizeBytes===b.sizeBytes&&
    a.contentDigest===b.contentDigest&&a.processorRevision===b.processorRevision;
}
const unavailable=():UploadResult=>({kind:'unavailable'});
const validCount=(n:unknown,max:number):n is number=>
  typeof n==='number'&&Number.isInteger(n)&&n>=0&&n<=max;
// Internal entry point. The processed bytes and processor evidence MUST be
// obtained together from an approved server-side decoder/scanner, never from
// a request body. No image processing or remote effects inside Db.tx.
export async function ingestMiniReportPhoto(db:Db,options:MiniPhotoIngestOptions,
  principal:unknown,body:unknown,processedBytes:Buffer,trustedEvidence:unknown):Promise<UploadResult>{
  const p=principalSchema.safeParse(principal),r=requestSchema.safeParse(body);
  if(!p.success||!r.success||!Buffer.isBuffer(processedBytes)||
    processedBytes.length<1000||processedBytes.length>MAX_BYTES)return {kind:'invalid'};
  if(!options.enabled||options.sandboxInstance||db.driver!=='pg')return unavailable();
  const bytes=Buffer.from(processedBytes);
  const target={...p.data,reportId:r.data.reportId};
  try{
    return await db.tx(async(q):Promise<UploadResult>=>{
      const a=readGrant(await options.lockedAuthority(q,target),target);
      if(!a)return unavailable();
      const row=await q.one<ReportRow>(`select owner_id,id::text as id,payload::text as payload_text,
        garage_vehicle_id::text as garage_vehicle_id,garage_trailer_id::text as garage_trailer_id,
        diagnostic_order_id::text as diagnostic_order_id
        from mini_private_reports where owner_id=$1 and id=$2::uuid for update`,
        [target.reportOwnerId,target.reportId]);
      const digest=row&&reportDigest(row,a);
      if(!digest)return unavailable();
      const envelope=sealMiniReportPhoto({id:r.data.photoId,reportOwnerId:a.reportOwnerId,
        reportId:a.reportId,organizationId:a.organizationId,uploadedBy:a.actorId,
        scope:a.scope,authorityEpoch:a.authorityEpoch,reportDigest:digest,mediaType:r.data.mediaType},
        bytes,trustedEvidence,options.keyVersion,options.keys);
      if(!envelope)return unavailable();
      const old=await q.one<StoredRow>(`select metadata,iv,tag,ciphertext,state
        from mini_report_protected_photos
        where report_owner_id=$1 and report_id=$2::uuid and id=$3::uuid for update`,
        [target.reportOwnerId,target.reportId,r.data.photoId]);
      if(old){
        if(old.state!=='protected_verified')return unavailable();
        const m=miniPhotoMetadataSchema.safeParse(old.metadata);
        if(!m.success)return unavailable();
        if(!sameUpload(m.data,envelope.metadata))return {kind:'conflict'};
        const plaintext=openMiniReportPhoto(old,options.keys);
        if(!plaintext)return unavailable();
        const exact=plaintext.equals(bytes);plaintext.fill(0);
        if(!exact)return unavailable();
      }else{
        // Bounded queries deliberately count revoked records too. The owner
        // lock is mandatory for enforcing the cross-report cap atomically.
        const count=await q.one<{n:number}>(`select count(*)::int as n from
          (select 1 from mini_report_protected_photos where report_owner_id=$1
            and report_id=$2::uuid limit 13) bounded`,[target.reportOwnerId,target.reportId]);
        const total=await q.one<{n:number}>(`select count(*)::int as n from
          (select 1 from mini_report_protected_photos where report_owner_id=$1
            limit 201) bounded`,[target.reportOwnerId]);
        if(!validCount(count?.n,REPORT_LIMIT+1)||!validCount(total?.n,OWNER_LIMIT+1)||
          total.n<count.n)return unavailable();
        if(count.n>=REPORT_LIMIT||total.n>=OWNER_LIMIT)return {kind:'capacity'};
      }
      const final=readGrant(await options.lockedAuthority(q,target),target);
      if(!final||!sameGrant(a,final))return unavailable();
      if(old)return {kind:'accepted',photoId:r.data.photoId};
      const saved=await q.one<{id:string}>(`insert into mini_report_protected_photos
        (report_owner_id,report_id,id,metadata,iv,tag,ciphertext,state)
        values($1,$2::uuid,$3::uuid,$4::jsonb,$5,$6,$7,'protected_verified')
        returning id::text as id`,[target.reportOwnerId,target.reportId,r.data.photoId,
        JSON.stringify(envelope.metadata),envelope.iv,envelope.tag,envelope.ciphertext]);
      if(saved?.id!==r.data.photoId)throw new Error('mini_photo_insert_unconfirmed');
      return {kind:'accepted',photoId:r.data.photoId};
    });
  }finally{bytes.fill(0);}
}
