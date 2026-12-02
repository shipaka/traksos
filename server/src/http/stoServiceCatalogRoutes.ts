import {z} from 'zod';
import type {Db} from '../db/index.ts';
import {sha256} from '../util.ts';
import {bad,forbidden,HttpError,parse,type Ctx,type Router} from './router.ts';
import {StoServiceCatalog,stoCatalogChangeSchema,stoCatalogDigestReceiptSchema,type StoCatalogReceiptAuthority} from '../services/stoServiceCatalog.ts';

const base='/api/sto-service-catalog/:centerId';
const uuid=z.string().uuid().refine(v=>v===v.toLowerCase());
const fingerprint=(v:unknown)=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
export const STO_CATALOG_HTTP_MAX_BYTES=900000;
export interface StoServiceCatalogBudget{
  consume(actorId:string,operation:'service-catalog-read'|'service-catalog-write'):Promise<boolean>;
}
function context(c:Ctx){
  const header=c.req.headers.authorization;
  if(!c.user||c.user.status!=='active'||!c.user.roles.includes('service')||
    !uuid.safeParse(c.user.id).success||typeof header!=='string'||
    !/^Bearer [A-Za-z0-9._~+\/=-]{1,512}$/.test(header))throw forbidden();
  if(c.query.size!==0)throw bad('sto_catalog_query');
  return {user:c.user,sessionHash:sha256(header.slice(7)),centerId:parse(uuid,c.params.centerId)};
}
type Actor=ReturnType<typeof context>;
async function live(db:Db,a:Actor){
  const row=await db.one<{ok:boolean}>(`select exists(
    select 1 from sessions s join users u on u.id=s.user_id
      join service_centers sc on sc.owner_id=u.id
    where s.token_hash=$1 and s.user_id=$2 and sc.id=$3
      and s.expires_at>clock_timestamp() and 'service'=any(u.roles)
      and u.status='active' and u.deleted_at is null and u.delete_requested_at is null
      and u.admin_preview_until is null
  ) as ok`,[a.sessionHash,a.user.id,a.centerId]);
  if(row?.ok!==true)throw forbidden();
}
/** Deliberately not mounted. Requires canonical catalog candidate schema,
 * independently reviewed deletion/retention policy and durable budget. */
export function registerStoServiceCatalogRoutes(r:Router,db:Db,options:{
  enabled?:boolean;budget?:StoServiceCatalogBudget;
  receipt?:{compact?:boolean;authority:StoCatalogReceiptAuthority;budget:{consume(actorId:string):Promise<boolean>}};
}={}){
  if(options.enabled!==true)return;
  if(db.driver!=='pg'||typeof options.budget?.consume!=='function')
    throw Error('STO catalog management dependencies unavailable');
  const receipt=options.receipt;
  if(receipt&&(typeof receipt.authority?.authorize!=='function'||typeof receipt.budget?.consume!=='function'))
    throw Error('STO catalog receipt dependencies unavailable');
  const service=new StoServiceCatalog(db),budget=options.budget;
  async function begin(a:Actor,operation:'service-catalog-read'|'service-catalog-write'){
    if(await budget.consume(a.user.id,operation)!==true)throw new HttpError(429,'sto_catalog_budget');
    await live(db,a);
  }
  r.get(base+'/current',['service'],async(c:Ctx)=>{
    const a=context(c);await begin(a,'service-catalog-read');
    const result=await service.current(a.user,a.sessionHash,a.centerId);
    await live(db,a);
    if(result.centerId!==a.centerId)throw Error('unexpected catalog scope');
    if(result.snapshot===null&&result.fingerprint===null)
      return {centerId:a.centerId,kind:'none' as const};
    if(result.snapshot?.centerId!==a.centerId||!fingerprint(result.fingerprint))
      throw Error('unexpected catalog snapshot');
    return {centerId:a.centerId,kind:'catalog' as const,revision:result.snapshot.revision,
      fingerprint:result.fingerprint,items:result.snapshot.items};
  });
  // POST transports the exact original command without putting its key or
  // content in a URL. This route never invokes the write path.
  if(receipt)r.post(base+'/receipt',['service'],async(c:Ctx)=>{
    const a=context(c);
    if(typeof c.rawBody!=='string'||Buffer.byteLength(c.rawBody)>STO_CATALOG_HTTP_MAX_BYTES)
      throw bad('sto_catalog_size');
    const body=parse(stoCatalogChangeSchema,c.body);
    if(await receipt.budget.consume(a.user.id)!==true)throw new HttpError(429,'sto_catalog_receipt_budget');
    await live(db,a);
    const result=await service.receipt(a.user,a.sessionHash,a.centerId,body,receipt.authority);
    await live(db,a);
    if(result.centerId!==a.centerId)throw Error('unexpected catalog receipt scope');
    if(result.kind==='not_observed')return result;
    if(result.requestKey!==body.requestKey||result.revision!==String(body.expectedVersion+1)||!fingerprint(result.fingerprint))
      throw Error('unexpected catalog receipt');
    return result;
  });
  if(receipt?.compact===true)r.post(base+'/receipt-digest',['service'],async(c:Ctx)=>{
    const a=context(c);
    if(typeof c.rawBody!=='string'||Buffer.byteLength(c.rawBody)>512)throw bad('sto_catalog_size');
    const body=parse(stoCatalogDigestReceiptSchema,c.body);
    // Share Q13 receipt budget; alternate encoding must not bypass it.
    if(await receipt.budget.consume(a.user.id)!==true)throw new HttpError(429,'sto_catalog_receipt_budget');
    await live(db,a);
    const result=await service.receiptByDigest(a.user,a.sessionHash,a.centerId,body,receipt.authority);
    await live(db,a);
    if(result.centerId!==a.centerId)throw Error('unexpected catalog receipt scope');
    if(result.kind==='not_observed')return result;
    if(result.requestKey!==body.requestKey||result.revision!==String(body.expectedVersion+1)||!fingerprint(result.fingerprint))
      throw Error('unexpected catalog receipt');
    return result;
  });
  r.post(base+'/replace',['service'],async(c:Ctx)=>{
    const a=context(c);
    if(typeof c.rawBody!=='string'||Buffer.byteLength(c.rawBody)>STO_CATALOG_HTTP_MAX_BYTES)
      throw bad('sto_catalog_size');
    const body=parse(stoCatalogChangeSchema,c.body);
    await begin(a,'service-catalog-write');
    const result=await service.replace(a.user,a.sessionHash,a.centerId,body);
    await live(db,a);
    if(result.centerId!==a.centerId||result.revision!==String(body.expectedVersion+1)||!fingerprint(result.fingerprint))
      throw Error('unexpected catalog change acknowledgement');
    return {...result,requestKey:body.requestKey};
  });
}
