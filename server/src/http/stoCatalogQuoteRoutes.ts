import {z} from 'zod';
import type {Db} from '../db/index.ts';
import {sha256} from '../util.ts';
import {bad,forbidden,HttpError,parse,type Ctx,type Router} from './router.ts';
import {StoRepairRevisions,type StoCatalogProvider} from '../services/stoRepairRevisions.ts';

const base='/api/sto-repair-revisions/:bookingId/catalog';
const uuid=z.string().uuid().refine(v=>v===v.toLowerCase());
const version=z.number().int().min(1).max(Number.MAX_SAFE_INTEGER);
const key=z.string().min(1).max(128).refine(v=>v.trim()===v);
const fingerprint=z.string().regex(/^[a-f0-9]{64}$/);
const submit=z.object({
  centerId:uuid,version,catalogRevision:key,
  lines:z.array(z.object({itemId:key,itemRevision:key,
    quantityMilli:z.number().int().min(1).max(1000000000)}).strict()).min(1).max(100),
  requestKey:z.string().regex(/^[A-Za-z0-9_-]{16,100}$/),
  reason:z.string().trim().max(500).optional(),
}).strict();
const decide=z.object({centerId:uuid,version,fingerprint,decision:z.enum(['accepted','rejected'])}).strict();
type Side='station'|'customer';
type Operation='catalog-read'|'catalog-submit'|'catalog-decide';
export interface StoCatalogHttpBudget {
  /** Durable shared global and actor limits; no credentials or private body in logs. */
  consume(actorId:string,operation:Operation):Promise<boolean>;
}
function context(c:Ctx,side:Side){
  const role=side==='station'?'service':'client';
  const header=c.req.headers.authorization;
  if(!c.user||c.user.status!=='active'||!c.user.roles.includes(role)||
    !uuid.safeParse(c.user.id).success||typeof header!=='string'||
    !/^Bearer [A-Za-z0-9._~+\/=-]{1,512}$/.test(header))throw forbidden();
  return {user:c.user,sessionHash:sha256(header.slice(7)),bookingId:parse(uuid,c.params.bookingId)};
}
type Actor=ReturnType<typeof context>;
function body(c:Ctx){
  if(c.query.size!==0||typeof c.rawBody!=='string'||Buffer.byteLength(c.rawBody)>32768)
    throw bad('sto_catalog_size_or_query');
  return c.body;
}
function centerQuery(c:Ctx){
  if(c.query.size!==1||!c.query.has('centerId'))throw bad('sto_catalog_query');
  return parse(uuid,c.query.get('centerId'));
}
async function liveScope(db:Db,a:Actor,side:Side,centerId:string){
  const row=await db.one<{ok:boolean}>(`select exists(
    select 1 from sessions s join users u on u.id=s.user_id
      join service_bookings b on b.id=$3 join service_centers sc on sc.id=b.center_id
    where s.token_hash=$1 and s.user_id=$2 and s.expires_at>clock_timestamp()
      and b.center_id=$4 and u.status='active' and u.deleted_at is null
      and u.delete_requested_at is null and u.admin_preview_until is null
      and (($5='station' and 'service'=any(u.roles) and sc.owner_id=u.id)
        or ($5='customer' and 'client'=any(u.roles) and u.owner_id is null and b.client_id=u.id))
  ) as ok`,[a.sessionHash,a.user.id,a.bookingId,centerId,side]);
  if(row?.ok!==true)throw forbidden();
}

/** Deliberately unmounted. Requires approved catalog, budget, migration,
 * coordinated legacy route fencing and an independently reviewed release. */
export function registerStoCatalogQuoteRoutes(r:Router,db:Db,options:{
  enabled?:boolean;provider?:StoCatalogProvider;budget?:StoCatalogHttpBudget;
}={}){
  if(options.enabled!==true)return;
  if(db.driver!=='pg'||typeof options.provider!=='function'||typeof options.budget?.consume!=='function')
    throw Error('STO catalog HTTP dependencies unavailable');
  const service=new StoRepairRevisions(db,options.provider),budget=options.budget;
  async function begin(a:Actor,side:Side,centerId:string,op:Operation){
    if(await budget.consume(a.user.id,op)!==true)throw new HttpError(429,'sto_catalog_budget');
    await liveScope(db,a,side,centerId);
  }
  for(const side of ['station','customer'] as const){
    r.get(base+'/'+side+'/current',[side==='station'?'service':'client'],async(c:Ctx)=>{
      const a=context(c,side),centerId=centerQuery(c);
      await begin(a,side,centerId,'catalog-read');
      const result=await service.currentCatalog(a.user,a.sessionHash,a.bookingId,side,centerId);
      await liveScope(db,a,side,centerId);
      if(result.centerId!==centerId||result.bookingId!==a.bookingId||
        (result.revision&&result.revision.orderId!==a.bookingId))throw Error('unexpected catalog scope');
      const scope={centerId,bookingId:a.bookingId,bookingStatus:result.bookingStatus};
      if(!result.revision&&result.binding===null)return {...scope,kind:'none' as const};
      if(result.revision&&result.binding?.kind==='legacy')return {...scope,kind:'legacy' as const,
        version:result.revision.version,status:result.revision.status};
      if(result.revision&&result.binding?.kind==='catalog'){
        const {quote,fingerprint:stored}=result.binding;
        if(quote.centerId!==centerId||quote.bookingId!==a.bookingId||quote.version!==result.revision.version||
          quote.fingerprint!==stored)throw Error('unexpected catalog binding');
        return {...scope,kind:'catalog' as const,status:result.revision.status,
          decisionAvailable:result.decisionAvailable===true,quote};
      }
      throw Error('missing catalog binding');
    });
  }
  r.post(base+'/station/submit',['service'],async(c:Ctx)=>{
    const a=context(c,'station'),b=parse(submit,body(c));
    await begin(a,'station',b.centerId,'catalog-submit');
    const {requestKey,reason,...request}=b;
    const result=await service.submitCatalog(a.user,a.sessionHash,{...request,bookingId:a.bookingId},requestKey,reason);
    await liveScope(db,a,'station',b.centerId);
    if(result.revision.orderId!==a.bookingId||result.revision.version!==b.version||
      !fingerprint.safeParse(result.fingerprint).success)throw Error('unexpected catalog acknowledgement');
    return {bookingId:a.bookingId,centerId:b.centerId,version:b.version,
      status:result.revision.status,fingerprint:result.fingerprint};
  });
  r.post(base+'/customer/decide',['client'],async(c:Ctx)=>{
    const a=context(c,'customer'),b=parse(decide,body(c));
    await begin(a,'customer',b.centerId,'catalog-decide');
    const result=await service.decideCatalog(a.user,a.sessionHash,{...b,bookingId:a.bookingId});
    await liveScope(db,a,'customer',b.centerId);
    if(result.revision.orderId!==a.bookingId||result.revision.version!==b.version||
      result.revision.status!==b.decision||result.fingerprint!==b.fingerprint)
      throw Error('unexpected catalog decision acknowledgement');
    return {bookingId:a.bookingId,centerId:b.centerId,version:b.version,
      status:result.revision.status,fingerprint:result.fingerprint};
  });
}
