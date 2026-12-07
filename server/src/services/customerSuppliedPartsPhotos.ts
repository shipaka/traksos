import {createCipheriv,createDecipheriv,createHash,randomBytes,randomUUID} from 'node:crypto';
import type {Db,Queryable} from '../db/index.ts';
import {bad,conflict,forbidden,notFound} from '../http/router.ts';
import type {CustomerPartsPhotoAuthority} from './customerSuppliedPartsAuthority.ts';
import {replayCustomerParts,type CustomerPartsAuthority,type PartsActor,type PartsProof} from './customerSuppliedPartsStore.ts';

const id=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const uuid=(v:unknown):v is string=>typeof v==='string'&&id.test(v);
const MAX_BYTES=1_400_000, MAX_INPUT=8_000_000, MAX_ORDER_PHOTOS=24;
type PhotoScope={orderId:string;scopeEpoch:string;photoId:string;uploaderId:string;requestId:string;keyId:string;sha256:string;sizeBytes:number};
type PhotoRow={id:string;order_id:string;scope_epoch:string;uploader_id:string;request_id:string;key_id:string;sha256:string;size_bytes:number;
  iv:Buffer;tag:Buffer;ciphertext:Buffer};
export interface CustomerPartsJpegSanitizer {
  /** Fully decode and re-encode JPEG, strip EXIF/GPS/metadata, enforce pixel,
   * resource and time ceilings. Header sniffing alone is NOT sufficient. */
  sanitize(input:Buffer):Promise<Buffer>;
}
export interface CustomerPartsPhotoKeys {
  /** Dedicated managed keys, unrelated to bearer/config.secret or repair photos. */
  active():{id:string;key:Buffer};
  get(id:string):Buffer|null;
}
const jpeg=(b:unknown):b is Buffer=>Buffer.isBuffer(b)&&b.length>=1000&&b.length<=MAX_BYTES&&
  b[0]===255&&b[1]===216&&b[2]===255&&b[b.length-2]===255&&b[b.length-1]===217;
const digest=(b:Buffer)=>createHash('sha256').update(b).digest('hex');
function aad(s:PhotoScope){
  if(![s.orderId,s.scopeEpoch,s.photoId,s.uploaderId,s.requestId].every(uuid)||!/^[-A-Za-z0-9_.]{1,64}$/.test(s.keyId)||
    !/^[a-f0-9]{64}$/.test(s.sha256)||!Number.isInteger(s.sizeBytes)||s.sizeBytes<1000||s.sizeBytes>MAX_BYTES)throw Error('invalid photo scope');
  return Buffer.from(JSON.stringify(['traksos/customer-parts/photo/v1',s.orderId,s.scopeEpoch,s.photoId,s.uploaderId,s.requestId,s.keyId,s.sha256,s.sizeBytes]));
}
function keyBytes(key:Buffer|null):Buffer{
  if(!Buffer.isBuffer(key)||key.length!==32)throw Error('customer parts photo key unavailable');
  return Buffer.from(key);
}
export function sealCustomerPartsJpeg(scope:PhotoScope,bytes:Buffer,key:Buffer){
  if(!jpeg(bytes)||bytes.length!==scope.sizeBytes||digest(bytes)!==scope.sha256)throw Error('invalid sanitized JPEG');
  const iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',keyBytes(key),iv);
  cipher.setAAD(aad(scope));
  const ciphertext=Buffer.concat([cipher.update(bytes),cipher.final()]);
  return {iv,tag:cipher.getAuthTag(),ciphertext};
}
export function openCustomerPartsJpeg(scope:PhotoScope,record:{iv:Buffer;tag:Buffer;ciphertext:Buffer},key:Buffer):Buffer{
  if(!Buffer.isBuffer(record.iv)||record.iv.length!==12||!Buffer.isBuffer(record.tag)||record.tag.length!==16||
    !Buffer.isBuffer(record.ciphertext)||record.ciphertext.length!==scope.sizeBytes)throw Error('invalid encrypted photo');
  const d=createDecipheriv('aes-256-gcm',keyBytes(key),record.iv);
  d.setAAD(aad(scope));d.setAuthTag(record.tag);
  const bytes=Buffer.concat([d.update(record.ciphertext),d.final()]);
  if(!jpeg(bytes)||digest(bytes)!==scope.sha256)throw Error('corrupt customer parts photo');
  return bytes;
}
function scopeOf(r:PhotoRow):PhotoScope{
  return {orderId:r.order_id,scopeEpoch:r.scope_epoch,photoId:r.id,uploaderId:r.uploader_id,requestId:r.request_id,keyId:r.key_id,sha256:r.sha256,sizeBytes:r.size_bytes};
}
/** References from the list may use photos of either current client participant
 * within the exact live scope. A replacement must not reuse performer repair
 * evidence or another order/epoch. Actual bytes use the separate attached read. */
export class PgCustomerPartsPhotoEvidence implements CustomerPartsPhotoAuthority{
  async check(q:Queryable,a:PartsActor,p:PartsProof,ids:readonly string[],op:'read'|'write'):Promise<boolean>{
    if(p.actorId!==a.userId||!uuid(p.binding.orderId)||!uuid(p.scopeEpoch)||ids.length>250||
      ids.some(v=>!uuid(v))||new Set(ids).size!==ids.length||
      (op==='write'&&(!p.canReplace||p.role==='performer')))return false;
    if(!ids.length)return true;
    const rows=await q.query<{id:string}>(`select id from customer_supplied_part_photos
      where order_id=$1 and scope_epoch=$2 and id=any($3::uuid[]) for share`,[p.binding.orderId,p.scopeEpoch,[...ids]]);
    const actual=new Set(rows.map(r=>r.id));
    return rows.length===ids.length&&actual.size===ids.length&&ids.every(v=>actual.has(v));
  }
}
function sameProof(a:PartsProof,b:PartsProof){
  return a.actorId===b.actorId&&a.binding.orderId===b.binding.orderId&&a.binding.clientId===b.binding.clientId&&
    a.binding.vehicleId===b.binding.vehicleId&&a.scopeEpoch===b.scopeEpoch&&a.role===b.role&&
    (a.assignment===null?b.assignment===null:b.assignment!==null&&a.assignment.performerId===b.assignment.performerId&&a.assignment.epoch===b.assignment.epoch)&&
    a.canReplace===b.canReplace&&a.canReview===b.canReview;
}
const fields='id,order_id,scope_epoch,uploader_id,request_id,key_id,sha256,size_bytes,iv,tag,ciphertext';
export class CustomerSuppliedPartsPhotos {
  constructor(private db:Db,private authority:CustomerPartsAuthority,private sanitizer:CustomerPartsJpegSanitizer,private keys:CustomerPartsPhotoKeys){
    if(db.driver!=='pg'||typeof authority?.authorize!=='function'||typeof authority?.photos!=='function'||
      typeof sanitizer?.sanitize!=='function'||typeof keys?.active!=='function'||typeof keys?.get!=='function')throw Error('canonical photo providers required');
  }
  private async lock(q:Queryable,a:PartsActor,orderId:string){
    if(!uuid(a?.userId)||!uuid(orderId)||!/^[a-f0-9]{64}$/.test(a.sessionHash))throw forbidden();
    await q.query('select pg_advisory_xact_lock(hashtextextended($1, 0))',['customer-parts:'+orderId]);
  }
  private async proof(q:Queryable,a:PartsActor,orderId:string):Promise<PartsProof>{
    const p=await this.authority.authorize(q,a,orderId);
    if(!p||p.actorId!==a.userId||p.binding.orderId!==orderId||!uuid(p.scopeEpoch)||
      !uuid(p.binding.clientId)||(p.binding.vehicleId!==null&&!uuid(p.binding.vehicleId))||
      !['client','driver','performer'].includes(p.role)||
      (p.assignment!==null&&(!uuid(p.assignment?.performerId)||!uuid(p.assignment?.epoch)))||
      typeof p.canReplace!=='boolean'||typeof p.canReview!=='boolean'||
      (p.role==='client'&&p.binding.clientId!==a.userId)||
      (p.role==='performer'&&(p.binding.clientId===a.userId||!p.canReview||p.canReplace||p.assignment?.performerId!==a.userId))||
      (p.role!=='performer'&&(!p.canReplace||p.canReview)))throw forbidden();
    return structuredClone(p);
  }
  private writable(p:PartsProof,scopeEpoch:string){
    if(!p.canReplace||p.role==='performer'||p.scopeEpoch!==scopeEpoch)throw forbidden();
  }
  async upload(a:PartsActor,orderId:string,scopeEpoch:string,requestId:string,input:Buffer){
    if(!uuid(scopeEpoch)||!uuid(requestId)||!Buffer.isBuffer(input)||input.length<1000||input.length>MAX_INPUT)throw bad('customer_parts_photo_invalid');
    // Snapshot caller-owned inputs before the first await. Revalidate exact
    // authority across decoding even if a faulty provider reuses a scope epoch.
    a={...a};
    const original=Buffer.from(input);
    const before=await this.db.tx(async q=>{
      await this.lock(q,a,orderId);
      const p=await this.proof(q,a,orderId);
      this.writable(p,scopeEpoch);
      return p;
    });
    const decoded=await this.sanitizer.sanitize(original);
    const bytes=Buffer.isBuffer(decoded)?Buffer.from(decoded):decoded;
    if(!jpeg(bytes))throw bad('customer_parts_photo_invalid');
    const sha256=digest(bytes);
    return this.db.tx(async q=>{
      await this.lock(q,a,orderId);
      const p=await this.proof(q,a,orderId);this.writable(p,scopeEpoch);
      if(!sameProof(before,p))throw forbidden();
      const prior=await q.one<{id:string;sha256:string;size_bytes:number}>(`select id,sha256,size_bytes from customer_supplied_part_photos
        where order_id=$1 and scope_epoch=$2 and uploader_id=$3 and request_id=$4 for share`,[orderId,scopeEpoch,a.userId,requestId]);
      if(prior){
        if(!uuid(prior.id)||prior.sha256!==sha256||prior.size_bytes!==bytes.length)throw conflict('customer_parts_photo_request_conflict');
        if(!sameProof(p,await this.proof(q,a,orderId)))throw forbidden();
        return {id:prior.id,duplicate:true};
      }
      // Lifetime cap per order, including old scopes and unlinked drafts.
      const count=await q.one<{n:number}>('select count(*)::int as n from customer_supplied_part_photos where order_id=$1',[orderId]);
      if(!count||!Number.isInteger(count.n)||count.n<0||count.n>=MAX_ORDER_PHOTOS)throw conflict('customer_parts_photo_limit');
      const active=this.keys.active();
      const scope:PhotoScope={orderId,scopeEpoch,photoId:randomUUID(),uploaderId:a.userId,requestId,keyId:active.id,sha256,sizeBytes:bytes.length};
      const sealed=sealCustomerPartsJpeg(scope,bytes,active.key);
      if(!sameProof(p,await this.proof(q,a,orderId)))throw forbidden();
      const result=await q.one<{id:string}>(`insert into customer_supplied_part_photos
        (id,order_id,scope_epoch,uploader_id,request_id,key_id,sha256,size_bytes,iv,tag,ciphertext)
        values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) returning id`,
        [scope.photoId,orderId,scopeEpoch,a.userId,requestId,scope.keyId,sha256,bytes.length,sealed.iv,sealed.tag,sealed.ciphertext]);
      if(result?.id!==scope.photoId)throw Error('customer parts photo insert failed');
      return {id:scope.photoId,duplicate:false};
    });
  }
  async file(a:PartsActor,orderId:string,scopeEpoch:string,photoId:string){
    if(!uuid(scopeEpoch)||!uuid(photoId))throw notFound();
    a={...a};
    return this.db.tx(async q=>{
      await this.lock(q,a,orderId);
      const p=await this.proof(q,a,orderId);
      if(p.scopeEpoch!==scopeEpoch)throw forbidden();
      const clock=await q.one<{ms:string}>('select floor(extract(epoch from clock_timestamp())*1000)::bigint::text as ms');
      if(!clock||!/^\d+$/.test(clock.ms))throw Error('missing photo clock');
      const rows=await q.query<{revision:number;event:unknown}>(`select revision,event from customer_supplied_part_events
        where order_id=$1 and scope_epoch=$2 order by revision limit 501`,[orderId,scopeEpoch]);
      if(rows.some((r,i)=>r.revision!==i+1))throw Error('invalid parts history');
      const {snapshot}=replayCustomerParts(p.binding,p.scopeEpoch,rows.map(r=>r.event),Number(clock.ms));
      if(!snapshot?.items.some(part=>part.photoIds.includes(photoId)))throw notFound();
      if(!await this.authority.photos(q,a,p,[photoId],'read'))throw forbidden();
      const row=await q.one<PhotoRow>('select '+fields+' from customer_supplied_part_photos where id=$1 and order_id=$2 and scope_epoch=$3 for share',[photoId,orderId,scopeEpoch]);
      if(!row||row.id!==photoId||row.order_id!==orderId||row.scope_epoch!==scopeEpoch)throw notFound();
      const body=openCustomerPartsJpeg(scopeOf(row),row,keyBytes(this.keys.get(row.key_id)));
      if(!sameProof(p,await this.proof(q,a,orderId)))throw forbidden();
      return {mime:'image/jpeg' as const,body};
    });
  }
}
