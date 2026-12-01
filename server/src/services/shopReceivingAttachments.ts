import {createHash,createCipheriv,createDecipheriv,randomBytes,randomUUID} from 'node:crypto';
import {z} from 'zod';
import type {Queryable} from '../db/index.ts';
import {bad,conflict,forbidden,notFound,type AuthUser} from '../http/router.ts';
import {ShopReceivingStore,receivingDigest,type ReceivingEvidenceChoices} from './shopReceivingStore.ts';

const uuid=z.string().uuid().refine(s=>s===s.toLowerCase());
const key=z.string().min(1).max(128).regex(/^[A-Za-z0-9._:-]+$/);
const mime=z.enum(['image/jpeg','image/png','image/webp']);
const kind=z.enum(['photo','document']);
const MAX_BYTES=600_000,MAX_FILES=30,MAX_TOTAL=12_000_000;
const scopeSchema=z.object({orderId:uuid,legalScope:key,authorityRevision:key,version:z.number().int().min(0).max(200)}).strict();
const uploadSchema=scopeSchema.extend({requestId:uuid,kind,mime,dataBase64:z.string().min(4).max(800_000)}).strict();
const fileSchema=scopeSchema.extend({referenceId:uuid}).strict();
type Scope=z.infer<typeof scopeSchema>&{clientId:string;actorId:string};
type Mime=z.infer<typeof mime>;
type Kind=z.infer<typeof kind>;
type Metadata={id:string;orderId:string;clientId:string;uploaderId:string;legalScope:string;authorityRevision:string;
  requestId:string;kind:Kind;mime:Mime;sha256:string;sizeBytes:number;keyId:string};
type Row={id:string;order_id:string;client_id:string;uploader_id:string;legal_scope:string;authority_revision:string;
  request_id:string;kind:Kind;mime:Mime;sha256:string;size_bytes:number;key_id:string;iv:Buffer;tag:Buffer;ciphertext:Buffer};
export type AttachmentPermission=(q:Queryable,scope:Readonly<Scope>,action:'upload'|'file'|'choices',referenceId?:string)=>Promise<boolean>;
// Durable request budget must be consumed independently of the data transaction
// and BEFORE decoding. Caller must enforce transport body/connection limits.
export type AttachmentBudget=(actorId:string,action:'upload'|'file',bytes:number)=>Promise<boolean>;
export type ReceivingImageDecoder=(bytes:Buffer,mime:Mime)=>Promise<{width:number;height:number;mime:Mime}|null>;
type Keyring={activeId:string;get:(id:string)=>Buffer|null};
const hash=(bytes:Buffer)=>createHash('sha256').update(bytes).digest('hex');
const aad=(m:Metadata)=>Buffer.from('traksos-receiving-image-v1:'+receivingDigest(m),'utf8');
const meta=(r:Row):Metadata=>({id:r.id,orderId:r.order_id,clientId:r.client_id,uploaderId:r.uploader_id,
  legalScope:r.legal_scope,authorityRevision:r.authority_revision,requestId:r.request_id,kind:r.kind,mime:r.mime,
  sha256:r.sha256,sizeBytes:r.size_bytes,keyId:r.key_id});
function checkedKey(keys:Keyring,id:string){
  const k=keys.get(id);
  if(!Buffer.isBuffer(k)||k.length!==32)throw Error('Receiving image encryption key unavailable');
  return k;
}
export function sealReceivingImage(bytes:Buffer,m:Metadata,keyBytes:Buffer){
  if(bytes.length!==m.sizeBytes||hash(bytes)!==m.sha256||keyBytes.length!==32)throw Error('Invalid image sealing context');
  const iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',keyBytes,iv);
  cipher.setAAD(aad(m));
  return {iv,ciphertext:Buffer.concat([cipher.update(bytes),cipher.final()]),tag:cipher.getAuthTag()};
}
export function openReceivingImage(m:Metadata,encrypted:{iv:Buffer;tag:Buffer;ciphertext:Buffer},keyBytes:Buffer){
  if(!Buffer.isBuffer(encrypted.iv)||encrypted.iv.length!==12||!Buffer.isBuffer(encrypted.tag)||encrypted.tag.length!==16||
    !Buffer.isBuffer(encrypted.ciphertext)||encrypted.ciphertext.length!==m.sizeBytes||m.sizeBytes<1000||m.sizeBytes>MAX_BYTES||
    keyBytes.length!==32)throw Error('Invalid image envelope');
  const d=createDecipheriv('aes-256-gcm',keyBytes,encrypted.iv);
  d.setAAD(aad(m));d.setAuthTag(encrypted.tag);
  const bytes=Buffer.concat([d.update(encrypted.ciphertext),d.final()]);
  if(hash(bytes)!==m.sha256)throw Error('Receiving image digest mismatch');
  return bytes;
}
export function decodeReceivingBase64(value:string){
  if(value.length>800_000||value.length%4!==0||!/^[A-Za-z0-9+/]+={0,2}$/.test(value))throw bad('bad_image','Некорректный файл');
  const bytes=Buffer.from(value,'base64');
  if(bytes.length<1000||bytes.length>MAX_BYTES||bytes.toString('base64')!==value)throw bad('bad_image','Некорректный размер или кодировка');
  return bytes;
}
const matches=(r:Row,s:Scope)=>r.order_id===s.orderId&&r.client_id===s.clientId&&r.uploader_id===s.actorId&&
  r.legal_scope===s.legalScope&&r.authority_revision===s.authorityRevision;
const metadataColumns='id,order_id,client_id,uploader_id,legal_scope,authority_revision,request_id,kind,mime,sha256,size_bytes,key_id';
export class ShopReceivingAttachments{
  constructor(private store:ShopReceivingStore,private permission:AttachmentPermission,private budget:AttachmentBudget,
    private decode:ReceivingImageDecoder,private keys:Keyring){}
  private async permitted(q:Queryable,s:Scope,action:'upload'|'file'|'choices',ref?:string){
    if(await this.permission(q,s,action,ref)!==true)throw forbidden('Вложение недоступно');
  }
  async upload(actor:AuthUser|null,auth:string|undefined,input:unknown){
    const parsed=uploadSchema.safeParse(input);
    if(!parsed.success)throw bad('validation','Нужна фотография или скан документа');
    const {requestId,kind,mime,dataBase64,...scope}=parsed.data;
    // Authenticate before spending decode resources; final permission is
    // repeated after decoding, under the same lock as insertion.
    await this.store.withAttachmentScope(actor,auth,scope,'append',(q,s)=>this.permitted(q,s,'upload'));
    if(!actor||await this.budget(actor.id,'upload',dataBase64.length)!==true)throw forbidden('Лимит вложений');
    const bytes=decodeReceivingBase64(dataBase64);
    const decoded=await this.decode(bytes,mime);
    if(!decoded||decoded.mime!==mime||!Number.isSafeInteger(decoded.width)||!Number.isSafeInteger(decoded.height)||
      decoded.width<1||decoded.height<1||decoded.width>6000||decoded.height>6000||decoded.width*decoded.height>16_000_000)
      throw bad('bad_image','Изображение не прошло проверку');
    const sha256=hash(bytes);
    const saved=await this.store.withAttachmentScope(actor,auth,scope,'append',async(q,s)=>{
      await this.permitted(q,s,'upload');
      const prior=await q.one<Row>(`select ${metadataColumns} from shop_receiving_attachments
        where order_id=$1 and uploader_id=$2 and request_id=$3`,[s.orderId,s.actorId,requestId]);
      if(prior){
        if(!matches(prior,s)||prior.kind!==kind||prior.mime!==mime||prior.sha256!==sha256||prior.size_bytes!==bytes.length)
          throw conflict('request_reused','Идентификатор загрузки уже использован');
        return {referenceId:prior.id,kind,duplicate:true};
      }
      const usage=await q.one<{n:number;size:number}>(`select count(*)::int as n,coalesce(sum(size_bytes),0)::int as size
        from shop_receiving_attachments where order_id=$1`,[s.orderId]);
      if(!usage||usage.n>=MAX_FILES||usage.size+bytes.length>MAX_TOTAL)throw conflict('attachment_limit','Лимит вложений заказа');
      const id=randomUUID(),keyId=this.keys.activeId;
      if(!key.safeParse(keyId).success)throw Error('Invalid receiving encryption key ID');
      const m:Metadata={id,orderId:s.orderId,clientId:s.clientId,uploaderId:s.actorId,legalScope:s.legalScope,
        authorityRevision:s.authorityRevision,requestId,kind,mime,sha256,sizeBytes:bytes.length,keyId};
      const sealed=sealReceivingImage(bytes,m,checkedKey(this.keys,keyId));
      await q.query(`insert into shop_receiving_attachments
        (id,order_id,client_id,uploader_id,legal_scope,authority_revision,request_id,kind,mime,sha256,size_bytes,key_id,iv,tag,ciphertext)
        values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)`,
        [id,s.orderId,s.clientId,s.actorId,s.legalScope,s.authorityRevision,requestId,kind,mime,sha256,bytes.length,keyId,sealed.iv,sealed.tag,sealed.ciphertext]);
      return {referenceId:id,kind,duplicate:false};
    });
    // The insertion already committed. Recheck the same session, scope,
    // revision, permission and exact stored identity before acknowledging.
    return this.store.withAttachmentScope(actor,auth,scope,'append',async(q,s)=>{
      await this.permitted(q,s,'upload');
      const current=await q.one<Row>(`select ${metadataColumns} from shop_receiving_attachments
        where id=$1 and order_id=$2 and uploader_id=$3 and request_id=$4 for share`,
        [saved.referenceId,s.orderId,s.actorId,requestId]);
      if(!current||!matches(current,s)||current.kind!==kind||current.mime!==mime||
        current.sha256!==sha256||current.size_bytes!==bytes.length)
        throw conflict('attachment_changed','Загрузка могла сохраниться. Обновите список вложений.');
      return {...scope,requestId,...saved};
    });
  }
  readonly choices:ReceivingEvidenceChoices=async(q,s)=>{
    await this.permitted(q,s,'choices');
    const rows=await q.query<Row>(`select ${metadataColumns} from shop_receiving_attachments
      where order_id=$1 and client_id=$2 and uploader_id=$3 and legal_scope=$4 and authority_revision=$5
      order by created_at,id limit 31`,[s.orderId,s.clientId,s.actorId,s.legalScope,s.authorityRevision]);
    if(rows.length>MAX_FILES||rows.some(r=>!matches(r,s)||!kind.safeParse(r.kind).success))throw Error('Invalid receiving attachments');
    const choices=[];
    for(const [i,r] of rows.entries()){
      // No inherited ability to see another receiver's material.
      await this.permitted(q,s,'choices',r.id);
      choices.push({referenceId:r.id,kind:r.kind,label:(r.kind==='photo'?'Фото':'Скан документа')+' №'+(i+1)});
    }
    return {...s,choices};
  };
  async file(actor:AuthUser|null,auth:string|undefined,input:unknown){
    const parsed=fileSchema.safeParse(input);
    if(!parsed.success)throw bad('validation','Укажите вложение');
    const {referenceId,...scope}=parsed.data;
    await this.store.withAttachmentScope(actor,auth,scope,'read',(q,s)=>this.permitted(q,s,'file',referenceId));
    if(!actor||await this.budget(actor.id,'file',MAX_BYTES)!==true)throw forbidden('Лимит вложений');
    return this.store.withAttachmentScope(actor,auth,scope,'read',async(q,s)=>{
      await this.permitted(q,s,'file',referenceId);
      const r=await q.one<Row>(`select ${metadataColumns},iv,tag,ciphertext from shop_receiving_attachments
        where id=$1 and order_id=$2 and client_id=$3 and uploader_id=$4 and legal_scope=$5 and authority_revision=$6 for share`,
        [referenceId,s.orderId,s.clientId,s.actorId,s.legalScope,s.authorityRevision]);
      if(!r||!matches(r,s)||!mime.safeParse(r.mime).success)throw notFound('Вложение не найдено');
      const body=openReceivingImage(meta(r),r,checkedKey(this.keys,r.key_id));
      return {mime:r.mime,body};
    });
  }
}
