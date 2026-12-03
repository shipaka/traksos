import {createHash,randomBytes,createCipheriv,createDecipheriv} from 'node:crypto';
import {z} from 'zod';
import type {MiniAnnotationProviders} from './miniReportAnnotationStore.ts';

const id=z.string().uuid().transform(v=>v.toLowerCase());
const sha=z.string().regex(/^[a-f0-9]{64}$/);
const token=z.string().regex(/^[A-Za-z0-9_-]{1,128}$/);
const mime=z.enum(['image/jpeg','image/png','image/webp']);
const MAX_BYTES=1_400_000;
const MIN_BYTES=1000;
const binding=z.object({
  id,reportOwnerId:id,reportId:id,organizationId:id,uploadedBy:id,
  scope:z.object({kind:z.enum(['truck','trailer','order']),id}).strict(),
  authorityEpoch:token,reportDigest:sha,mediaType:mime,
}).strict();
export const miniPhotoMetadataSchema=binding.extend({sizeBytes:z.number().int().min(MIN_BYTES).max(MAX_BYTES),
  contentDigest:sha,keyVersion:token,processorRevision:token}).strict();
const evidence=z.object({contentDigest:sha,mediaType:mime,processorRevision:token,
  reencoded:z.literal(true),metadataStripped:z.literal(true),malwareCleared:z.literal(true)}).strict();
type Meta=z.infer<typeof miniPhotoMetadataSchema>;
export type MiniPhotoKeyring=(version:string)=>Buffer|null;
export type MiniPhotoEnvelope={metadata:Meta;iv:Buffer;tag:Buffer;ciphertext:Buffer};
const digest=(bytes:Buffer)=>createHash('sha256').update(bytes).digest('hex');
function recognizable(m:Meta['mediaType'],b:Buffer):boolean{
  if(m==='image/jpeg')return b[0]===255&&b[1]===216&&b[2]===255;
  if(m==='image/png')return b.subarray(0,8).equals(Buffer.from('89504e470d0a1a0a','hex'));
  return b.toString('ascii',0,4)==='RIFF'&&b.toString('ascii',8,12)==='WEBP';
}
function aad(m:Meta):Buffer{
  // Fixed ordered encoding: never depend on object property ordering or
  // a caller-supplied serialization. Bind content to its exact report/epoch.
  return Buffer.from(JSON.stringify(['mini-report-photo-v1',m.id,m.reportOwnerId,
    m.reportId,m.organizationId,m.uploadedBy,m.scope.kind,m.scope.id,
    m.authorityEpoch,m.reportDigest,m.mediaType,m.sizeBytes,m.contentDigest,
    m.keyVersion,m.processorRevision]),'utf8');
}
function keyFor(keys:MiniPhotoKeyring,version:string):Buffer|null{
  const k=keys(version);
  return Buffer.isBuffer(k)&&k.length===32?k:null;
}
// Internal primitive, not a public upload function. The evidence MUST be
// obtained from a trusted image processor for these exact output bytes.
export function sealMiniReportPhoto(rawBinding:unknown,bytes:Buffer,
  trustedEvidence:unknown,keyVersion:string,keys:MiniPhotoKeyring):MiniPhotoEnvelope|null{
  const b=binding.safeParse(rawBinding),e=evidence.safeParse(trustedEvidence);
  if(!b.success||!e.success||!Buffer.isBuffer(bytes)||
    bytes.length<MIN_BYTES||bytes.length>MAX_BYTES||
    e.data.mediaType!==b.data.mediaType||!recognizable(b.data.mediaType,bytes)||
    digest(bytes)!==e.data.contentDigest)return null;
  const m=miniPhotoMetadataSchema.safeParse({...b.data,sizeBytes:bytes.length,contentDigest:e.data.contentDigest,
    processorRevision:e.data.processorRevision,keyVersion});
  if(!m.success)return null;
  const key=keyFor(keys,m.data.keyVersion);
  if(!key)return null;
  const iv=randomBytes(12);
  const c=createCipheriv('aes-256-gcm',key,iv);
  c.setAAD(aad(m.data));
  const ciphertext=Buffer.concat([c.update(bytes),c.final()]);
  return {metadata:m.data,iv,tag:c.getAuthTag(),ciphertext};
}
// Internal integrity verification, not a read ACL or a public download route.
export function openMiniReportPhoto(raw:unknown,keys:MiniPhotoKeyring):Buffer|null{
  if(!raw||typeof raw!=='object')return null;
  const env=raw as Partial<MiniPhotoEnvelope>,m=miniPhotoMetadataSchema.safeParse(env.metadata);
  if(!m.success||!Buffer.isBuffer(env.iv)||env.iv.length!==12||
    !Buffer.isBuffer(env.tag)||env.tag.length!==16||
    !Buffer.isBuffer(env.ciphertext)||env.ciphertext.length!==m.data.sizeBytes)return null;
  const key=keyFor(keys,m.data.keyVersion);
  if(!key)return null;
  try{
    const c=createDecipheriv('aes-256-gcm',key,env.iv);
    c.setAAD(aad(m.data));c.setAuthTag(env.tag);
    const bytes=Buffer.concat([c.update(env.ciphertext),c.final()]);
    if(digest(bytes)!==m.data.contentDigest||!recognizable(m.data.mediaType,bytes))return null;
    return bytes;
  }catch{return null;}
}
type PhotoRow={metadata:unknown;iv:Buffer;tag:Buffer;ciphertext:Buffer;state:string};
// Called inside the existing append transaction AFTER authority/report locks.
// No photo URL, image bytes, content digest or key information is returned.
export function miniReportLockedPhotos(keys:MiniPhotoKeyring):MiniAnnotationProviders['lockedPhotos']{
  return async(q,target,photoIds,reportDigest)=>{
    const ids=z.array(id).max(5).safeParse(photoIds);
    if(!ids.success||new Set(ids.data).size!==ids.data.length||!sha.safeParse(reportDigest).success)return null;
    const out=[];
    for(const photoId of [...ids.data].sort()){
      const row=await q.one<PhotoRow>(`select metadata,iv,tag,ciphertext,state
        from mini_report_protected_photos
        where report_owner_id=$1 and report_id=$2::uuid and id=$3::uuid
        for update`,[target.reportOwnerId,target.reportId,photoId]);
      if(!row||row.state!=='protected_verified')return null;
      const m=miniPhotoMetadataSchema.safeParse(row.metadata);
      if(!m.success||m.data.id!==photoId||m.data.reportOwnerId!==target.reportOwnerId||
        m.data.reportId!==target.reportId||m.data.uploadedBy!==target.actorId||
        m.data.reportDigest!==reportDigest)return null;
      const verified=openMiniReportPhoto(row,keys);
      if(!verified)return null;
      verified.fill(0);
      const {sizeBytes:_size,contentDigest:_digest,keyVersion:_key,processorRevision:_processor,
        ...safe}=m.data;
      out.push({...safe,state:'protected_verified'});
    }
    // Existing planner independently checks scope, organization and epoch
    // against current authority. No fallback to order-photo permissions.
    return out;
  };
}
