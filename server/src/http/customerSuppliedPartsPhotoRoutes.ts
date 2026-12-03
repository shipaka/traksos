import {z} from 'zod';
import {Router,Raw,HttpError,bad,forbidden,notFound,type AuthedCtx} from './router.ts';
import {sha256} from '../util.ts';
import type {AuthService} from '../services/auth.ts';
import type {PartsActor} from '../services/customerSuppliedPartsStore.ts';
import type {CustomerSuppliedPartsPhotos} from '../services/customerSuppliedPartsPhotos.ts';

const id=z.string().uuid().refine(v=>v===v.toLowerCase());
// Fit under the existing 1 MB JSON parser, including envelope overhead.
const maxBody=950000,maxBytes=700000;
const upload=z.object({scopeEpoch:id,requestId:id,jpegBase64:z.string().min(1336).max(Math.ceil(maxBytes/3)*4)}).strict();
const receipt=z.object({id,duplicate:z.boolean()}).strict();
export interface CustomerPartsPhotoRouteGate {
  enabled():boolean;
  admit(actor:PartsActor,orderId:string,lane:'photo_upload'|'photo_read'):Promise<boolean>;
}
export function decodeCustomerPartsUpload(raw:unknown){
  const c=upload.safeParse(raw);
  if(!c.success)throw bad('customer_parts_photo_invalid');
  if(!/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(c.data.jpegBase64))throw bad('customer_parts_photo_invalid');
  const bytes=Buffer.from(c.data.jpegBase64,'base64');
  if(bytes.length<1000||bytes.length>maxBytes||bytes.toString('base64')!==c.data.jpegBase64||
     bytes[0]!==255||bytes[1]!==216||bytes[2]!==255)throw bad('customer_parts_photo_invalid');
  return {scopeEpoch:c.data.scopeEpoch,requestId:c.data.requestId,bytes};
}
/** Not mounted. Gate must be backed by the real primary-only readiness and
 * persistent admission. No static URL, query bearer, or preview endpoint. */
export function registerCustomerPartsPhotoRoutes(router:Router,auth:Pick<AuthService,'authenticate'>,
  photos:Pick<CustomerSuppliedPartsPhotos,'upload'|'file'>,gate:CustomerPartsPhotoRouteGate){
  if(typeof gate?.enabled!=='function'||typeof gate?.admit!=='function')throw Error('photo gate required');
  const base='/api/orders/:id/customer-parts/photos';
  async function actor(ctx:AuthedCtx){
    if(gate.enabled()!==true)throw notFound();
    const m=/^Bearer ([A-Za-z0-9_-]{43})$/.exec(typeof ctx.headers.authorization==='string'?ctx.headers.authorization:'');
    if(!m||!ctx.user||!id.safeParse(ctx.params.id).success||ctx.query.toString())throw forbidden();
    const u=await auth.authenticate(m[1]);
    if(!u||u.id!==ctx.user.id||u.status!=='active'||u.roles.length!==1||!['client','driver','master'].includes(u.roles[0]))throw forbidden();
    return {token:m[1],role:u.roles[0],actor:{userId:u.id,sessionHash:sha256(m[1])}};
  }
  async function recheck(a:Awaited<ReturnType<typeof actor>>){
    const u=await auth.authenticate(a.token);
    if(gate.enabled()!==true||!u||u.id!==a.actor.userId||u.status!=='active'||u.roles.length!==1||u.roles[0]!==a.role)throw forbidden();
  }
  router.post(base,true,async(ctx:AuthedCtx)=>{
    const a=await actor(ctx);
    if(a.role==='master')throw forbidden();
    if(typeof ctx.rawBody!=='string'||Buffer.byteLength(ctx.rawBody)>maxBody)throw new HttpError(413,'too_large');
    if(await gate.admit(a.actor,ctx.params.id,'photo_upload')!==true)throw new HttpError(429,'customer_parts_limit');
    const c=decodeCustomerPartsUpload(ctx.body);
    const result=receipt.parse(await photos.upload(a.actor,ctx.params.id,c.scopeEpoch,c.requestId,c.bytes));
    await recheck(a);
    return result;
  });
  router.get(base+'/:scopeEpoch/:photoId',true,async(ctx:AuthedCtx)=>{
    const a=await actor(ctx);
    if(!id.safeParse(ctx.params.scopeEpoch).success||!id.safeParse(ctx.params.photoId).success)throw notFound();
    if(await gate.admit(a.actor,ctx.params.id,'photo_read')!==true)throw new HttpError(429,'customer_parts_limit');
    const result=await photos.file(a.actor,ctx.params.id,ctx.params.scopeEpoch,ctx.params.photoId);
    if(result.mime!=='image/jpeg'||!Buffer.isBuffer(result.body)||result.body.length<1000||result.body.length>1400000)throw Error('invalid private image result');
    await recheck(a);
    return new Raw('image/jpeg',result.body,{'cache-control':'private, no-store','content-security-policy':"default-src 'none'",'cross-origin-resource-policy':'same-origin'});
  });
}
