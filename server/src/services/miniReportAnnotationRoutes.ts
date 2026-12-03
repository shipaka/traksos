import {createHash} from 'node:crypto';
import {z} from 'zod';
import type {Db} from '../db/index.ts';
import {Raw,HttpError,type Router,type Ctx} from '../http/router.ts';
import {miniAnnotationRequestSchema} from '../domain/miniReportAnnotation.ts';
import {appendMiniReportAnnotation,type MiniAnnotationProviders} from './miniReportAnnotationStore.ts';
import {ingestMiniReportPhoto,type MiniPhotoIngestOptions} from './miniReportPhotoIngest.ts';
import {readMiniReportPhoto,revokeMiniReportPhoto,type MiniPhotoAccessOptions} from './miniReportPhotoAccess.ts';
import {readMiniReportAnnotationHistory,type MiniHistoryOptions} from './miniReportAnnotationHistory.ts';

const id=z.string().uuid().transform(v=>v.toLowerCase());
const mime=z.enum(['image/jpeg','image/png','image/webp']);
const MAX_RAW_PHOTO=600_000; // base64 fits current 1 MB router body cap
const uploadSchema=z.object({photoId:id,mediaType:mime,
  base64:z.string().min(4).max(800_000)}).strict();
const annotationSchema=miniAnnotationRequestSchema;
type Action='append'|'history'|'upload'|'read'|'revoke';
type Principal={actorId:string;reportOwnerId:string};
type Services={append:MiniAnnotationProviders;ingest:MiniPhotoIngestOptions;
  access:MiniPhotoAccessOptions;history:MiniHistoryOptions};
export interface MiniAnnotationRouteOptions {
  enabled():boolean;
  sandboxInstance():boolean;
  // Mandatory ingress budget; must bound anonymous and authenticated
  // requests, before expensive DB/decoder work. No key/body logging.
  rateAllowed(input:{ip:string;credentialHash:string;action:Action}):Promise<boolean>;
  // Resolve current active Mini account from the key hash; bind owner and
  // account to the same credential, reject ambiguity, revoked/expired keys.
  // Never authorize solely with the preflight result: transactional providers
  // constructed by servicesFor must recheck the exact current credential.
  resolveAccount(credentialHash:string):Promise<unknown>;
  servicesFor(input:{credentialHash:string;ownerId:string;accountId:string}):Services;
  // Independently authorize upload for this report before expensive decode;
  // ingest transaction rechecks authorization after processing.
  uploadPreflight(input:{credentialHash:string;ownerId:string;accountId:string;reportId:string}):Promise<boolean>;
  // Trusted bounded decoder, re-encoder, metadata stripper and scanner.
  // Never pass client-supplied evidence. Must not log or persist raw bytes.
  processPhoto(bytes:Buffer,mediaType:z.infer<typeof mime>):Promise<{
    bytes:Buffer;evidence:unknown;mediaType:z.infer<typeof mime>
  }|null>;
}
const accountSchema=z.object({ownerId:id,accountId:id}).strict();
const unavailable=()=>new HttpError(404,'mini_annotation_unavailable','Недоступно');
const invalid=()=>new HttpError(400,'mini_annotation_invalid','Проверьте данные');
function decodePhoto(encoded:string):Buffer|null{
  if(encoded.length%4!==0||!/^[A-Za-z0-9+/]+={0,2}$/.test(encoded))return null;
  const bytes=Buffer.from(encoded,'base64');
  if(bytes.length<1000||bytes.length>MAX_RAW_PHOTO||bytes.toString('base64')!==encoded){
    bytes.fill(0);return null;
  }
  return bytes;
}
function checked<T extends {kind:string}>(result:T):T{
  if(result.kind==='unavailable')throw unavailable();
  if(result.kind==='invalid')throw invalid();
  if(result.kind==='conflict')throw new HttpError(409,'mini_annotation_conflict','Операция уже использована');
  if(result.kind==='capacity')throw new HttpError(409,'mini_annotation_capacity','Достигнут лимит');
  return result;
}
// Intentionally unmounted candidate registrar. All dependencies must be
// constructed and reviewed before registration in the application.
export function registerMiniReportAnnotationRoutes(r:Router,db:Db,o:MiniAnnotationRouteOptions){
  const root='/api/mini/private-reports/:reportId';
  async function context(c:Ctx,action:Action){
    if(!o.enabled()||o.sandboxInstance()||db.driver!=='pg')throw unavailable();
    const report=id.safeParse(c.params.reportId);
    if(!report.success)throw unavailable();
    const k=c.headers['x-mini-subscription-key'];
    if(typeof k!=='string'||!/^[0-9a-f]{64}$/.test(k))throw unavailable();
    const credentialHash=createHash('sha256').update(k).digest('hex');
    if(!await o.rateAllowed({ip:c.ip,credentialHash,action}))
      throw new HttpError(429,'mini_annotation_rate','Повторите позже');
    const account=accountSchema.safeParse(await o.resolveAccount(credentialHash));
    if(!account.success)throw unavailable();
    const binding={credentialHash,...account.data};
    const principal:Principal={actorId:account.data.ownerId,reportOwnerId:account.data.ownerId};
    return {reportId:report.data,binding,principal,services:o.servicesFor(binding)};
  }
  // Existing Mini authentication uses a subscription key, not browser login.
  r.post(root+'/annotations',false,async(c:Ctx)=>{
    const x=await context(c,'append');
    const request=annotationSchema.safeParse(c.body);
    if(!request.success||request.data.reportId!==x.reportId)throw invalid();
    const result=checked(await appendMiniReportAnnotation(db,x.services.append,x.principal,request.data));
    if(result.kind!=='accepted')throw unavailable();
    return {operationId:result.operationId};
  });
  r.get(root+'/annotations',false,async(c:Ctx)=>{
    const x=await context(c,'history');
    const result=checked(await readMiniReportAnnotationHistory(db,x.services.history,x.principal,{reportId:x.reportId}));
    if(result.kind!=='history')throw unavailable();
    return {reportId:result.reportId,items:result.items};
  });
  r.post(root+'/annotation-photos',false,async(c:Ctx)=>{
    const x=await context(c,'upload');
    const request=uploadSchema.safeParse(c.body);
    if(!request.success)throw invalid();
    if(!await o.uploadPreflight({...x.binding,reportId:x.reportId}))throw unavailable();
    const bytes=decodePhoto(request.data.base64);
    if(!bytes)throw invalid();
    let processed:Buffer|undefined;
    try{
      const p=await o.processPhoto(bytes,request.data.mediaType);
      if(!p||!Buffer.isBuffer(p.bytes))throw invalid();
      processed=p.bytes;
      const result=checked(await ingestMiniReportPhoto(db,x.services.ingest,x.principal,
        {reportId:x.reportId,photoId:request.data.photoId,mediaType:p.mediaType},processed,p.evidence));
      if(result.kind!=='accepted')throw unavailable();
      return {photoId:result.photoId};
    }finally{bytes.fill(0);processed?.fill(0);}
  });
  r.get(root+'/annotation-photos/:photoId',false,async(c:Ctx)=>{
    const x=await context(c,'read');
    const photo=id.safeParse(c.params.photoId);if(!photo.success)throw unavailable();
    const result=checked(await readMiniReportPhoto(db,x.services.access,x.principal,
      {reportId:x.reportId,photoId:photo.data}));
    if(result.kind!=='file')throw unavailable();
    return new Raw(result.mediaType,result.bytes,{'cache-control':'private, no-store',
      'content-disposition':'inline','x-content-type-options':'nosniff',
      'cross-origin-resource-policy':'same-origin'});
  });
  r.delete(root+'/annotation-photos/:photoId',false,async(c:Ctx)=>{
    const x=await context(c,'revoke');
    const photo=id.safeParse(c.params.photoId);if(!photo.success)throw unavailable();
    const result=checked(await revokeMiniReportPhoto(db,x.services.access,x.principal,
      {reportId:x.reportId,photoId:photo.data}));
    if(result.kind!=='revoked')throw unavailable();
    return {photoId:result.photoId,status:'revoked'};
  });
}
