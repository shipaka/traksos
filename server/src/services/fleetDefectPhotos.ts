import { createHash, createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { z } from 'zod';
import type { Db, Queryable } from '../db/index.ts';
import { bad, conflict, forbidden, notFound, type AuthUser } from '../http/router.ts';
import type { DefectScope } from './fleetDefectStore.ts';

const id=z.string().uuid().transform(v=>v.toLowerCase());
const scopeSchema=z.object({organizationId:id,vehicleId:id,defectId:id}).strict();
const purposeSchema=z.enum(['inspection','repair','verification']);
type Purpose=z.infer<typeof purposeSchema>;
const maxBytes=1_400_000, maxPhotos=24;
const maxEncoded=4*Math.ceil(maxBytes/3);
type Mime='image/jpeg'|'image/png'|'image/webp';
type Metadata={id:string;uploader_id:string;purpose:Purpose;mime:Mime;size_bytes:number;sha256:string;created_at:Date|string};
type Stored=Metadata&{iv:unknown;tag:unknown;ciphertext:unknown};
export interface DefectPhotoAuthorization {
  read(q:Queryable,actor:AuthUser,scope:DefectScope):Promise<void>;
  upload(q:Queryable,actor:AuthUser,scope:DefectScope,purpose:Purpose):Promise<void>;
}
const args=(s:DefectScope)=>[s.organizationId,s.vehicleId,s.defectId];
const bytea=(b:Buffer)=>'\\x'+b.toString('hex');
function bytes(v:unknown):Buffer {
  if(Buffer.isBuffer(v))return v;
  if(typeof v==='string'&&/^\\x(?:[a-f0-9]{2})*$/i.test(v))return Buffer.from(v.slice(2),'hex');
  throw Error('Invalid bytea');
}
const sha=(body:Buffer)=>createHash('sha256').update(body).digest('hex');
function sniff(mime:Mime,b:Buffer){
  if(mime==='image/jpeg')return b[0]===255&&b[1]===216&&b[2]===255;
  if(mime==='image/png')return b.subarray(0,8).equals(Buffer.from('89504e470d0a1a0a','hex'));
  return mime==='image/webp'&&b.length>=12&&b.toString('ascii',0,4)==='RIFF'&&b.toString('ascii',8,12)==='WEBP';
}
function parseImage(input:unknown){
  if(typeof input!=='string')throw bad('bad_image');
  if(input.length>maxEncoded+64)throw bad('too_large');
  const match=/^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/]+={0,2})$/.exec(input);
  if(!match)throw bad('bad_image');
  const mime=match[1] as Mime, body=Buffer.from(match[2],'base64');
  if(body.length>maxBytes)throw bad('too_large');
  if(body.length<1000||body.toString('base64')!==match[2]||!sniff(mime,body))throw bad('bad_image');
  return {mime,body};
}
// Bind the encrypted bytes to their exact scope, identity and metadata.
const aad=(s:DefectScope,m:Omit<Metadata,'created_at'>)=>Buffer.from(JSON.stringify([
  'fleet-defect-photo-v1',...args(s),m.id,m.uploader_id,m.purpose,m.mime,m.size_bytes,m.sha256,
]));
const publicMetadata=(r:Metadata)=>({id:r.id,uploaderId:r.uploader_id,purpose:r.purpose,
  mime:r.mime,sizeBytes:r.size_bytes,createdAt:r.created_at});

export class FleetDefectPhotos {
  private readonly key:Buffer;
  constructor(private readonly db:Db,secret:string,private readonly acl?:DefectPhotoAuthorization){
    if(typeof secret!=='string'||Buffer.byteLength(secret)<32)throw Error('Defect photo key requires a strong secret');
    this.key=createHash('sha256').update('traksos-fleet-defect-photos-v1:').update(secret).digest();
  }
  private context(actor:AuthUser,input:unknown){
    if(!this.acl||actor.status!=='active'||!id.safeParse(actor.id).success)throw forbidden();
    const s=scopeSchema.safeParse(input);
    if(!s.success)throw bad('invalid_defect_scope');
    return {acl:this.acl,scope:s.data};
  }
  private async stream(q:Queryable,s:DefectScope,write:boolean){
    const row=await q.one(`select defect_id from fleet_defects where organization_id=$1 and vehicle_id=$2 and defect_id=$3 for ${write?'update':'share'}`,args(s));
    if(!row)throw notFound('Дефект не найден');
  }
  async upload(actor:AuthUser,input:unknown,purpose:unknown,data:unknown){
    const {acl,scope:s}=this.context(actor,input);
    const p=purposeSchema.safeParse(purpose);
    if(!p.success)throw bad('invalid_photo_purpose');
    const {mime,body}=parseImage(data), digest=sha(body), uploader=actor.id.toLowerCase();
    return this.db.tx(async q=>{
      await acl.read(q,actor,s); await acl.upload(q,actor,s,p.data);
      await this.stream(q,s,true);
      const old=await q.one<Metadata>(`select id,uploader_id,purpose,mime,size_bytes,sha256,created_at from fleet_defect_photos
        where organization_id=$1 and vehicle_id=$2 and defect_id=$3 and uploader_id=$4 and purpose=$5 and sha256=$6`,
        [...args(s),uploader,p.data,digest]);
      if(old)return {...publicMetadata(old),replayed:true};
      const count=await q.one<{n:number}>(`select count(*)::int as n from fleet_defect_photos
        where organization_id=$1 and vehicle_id=$2 and defect_id=$3`,args(s));
      if(!count||!Number.isInteger(count.n)||count.n<0)throw conflict('photo_count_invalid');
      if(count.n>=maxPhotos)throw conflict('photos_limit');
      const photoId=randomBytes(16);
      photoId[6]=(photoId[6]&15)|64; photoId[8]=(photoId[8]&63)|128;
      const hex=photoId.toString('hex'),uuid=[hex.slice(0,8),hex.slice(8,12),hex.slice(12,16),hex.slice(16,20),hex.slice(20)].join('-');
      const meta={id:uuid,uploader_id:uploader,purpose:p.data,mime,size_bytes:body.length,sha256:digest};
      const iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',this.key,iv);
      cipher.setAAD(aad(s,meta));
      const encrypted=Buffer.concat([cipher.update(body),cipher.final()]);
      const row=await q.one<Metadata>(`insert into fleet_defect_photos
        (organization_id,vehicle_id,defect_id,id,uploader_id,purpose,mime,size_bytes,sha256,iv,tag,ciphertext)
        values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)
        returning id,uploader_id,purpose,mime,size_bytes,sha256,created_at`,
        [...args(s),uuid,uploader,p.data,mime,body.length,digest,bytea(iv),bytea(cipher.getAuthTag()),bytea(encrypted)]);
      if(!row)throw conflict('photo_not_saved');
      return {...publicMetadata(row),replayed:false};
    });
  }
  async list(actor:AuthUser,input:unknown){
    const {acl,scope:s}=this.context(actor,input);
    return this.db.tx(async q=>{
      await acl.read(q,actor,s);await this.stream(q,s,false);
      const rows=await q.query<Metadata>(`select id,uploader_id,purpose,mime,size_bytes,sha256,created_at from fleet_defect_photos
        where organization_id=$1 and vehicle_id=$2 and defect_id=$3 order by created_at,id limit 25`,args(s));
      if(rows.length>maxPhotos)throw conflict('photos_limit');
      return rows.map(publicMetadata);
    });
  }
  async file(actor:AuthUser,input:unknown,photoId:unknown){
    const {acl,scope:s}=this.context(actor,input),p=id.safeParse(photoId);
    if(!p.success)throw bad('invalid_photo_id');
    return this.db.tx(async q=>{
      await acl.read(q,actor,s);await this.stream(q,s,false);
      const row=await q.one<Stored>(`select id,uploader_id,purpose,mime,size_bytes,sha256,created_at,iv,tag,ciphertext from fleet_defect_photos
        where organization_id=$1 and vehicle_id=$2 and defect_id=$3 and id=$4`,[...args(s),p.data]);
      if(!row)throw notFound('Фотография не найдена');
      try{
        const iv=bytes(row.iv),tag=bytes(row.tag),encrypted=bytes(row.ciphertext);
        if(row.id!==p.data||iv.length!==12||tag.length!==16||encrypted.length!==row.size_bytes||encrypted.length>maxBytes)throw Error();
        const cipher=createDecipheriv('aes-256-gcm',this.key,iv);
        cipher.setAAD(aad(s,row));cipher.setAuthTag(tag);
        const body=Buffer.concat([cipher.update(encrypted),cipher.final()]);
        if(sha(body)!==row.sha256||!sniff(row.mime,body))throw Error();
        return {mime:row.mime,body};
      }catch{throw conflict('photo_integrity_failed','Не удалось подтвердить целостность фотографии');}
    });
  }
}
