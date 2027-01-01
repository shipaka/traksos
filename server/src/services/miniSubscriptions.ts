import { randomBytes, randomUUID, createHash } from 'node:crypto';
import { z } from 'zod';
import type { Db, Queryable } from '../db/index.ts';
import { bad, conflict, forbidden, notFound, parse, HttpError, type Router, type Ctx, type AuthedCtx } from '../http/router.ts';
import { config } from '../config.ts';
import {parseMiniOfflineDtcScope,buildMiniOfflineDtcPack,OFFLINE_TTL_MS} from '../domain/miniOfflineDtcPack.ts';
import {readPublishedDtc, OfflineDtcSourceOverflow} from '../domain/sharedDtcCatalog.ts';
import { searchTechBaseDtc } from '../http/techBaseDtcRoutes.ts';
import { registerMiniSharing } from './miniSharing.ts';
import { makeTechFolderDirectory } from '../domain/techBaseFolderRegistry.ts';
import { techBaseAudience, techBaseDirectoryForRoles, techBaseIllustratedVersionForRoles } from '../domain/techbase.ts';
import {readMiniTechBaseIllustration} from '../domain/miniSharedTechBaseIllustration.ts';
import {miniSharedIllustrationKey} from '../domain/miniSharedTechBaseIllustrationKey.ts';
import {resolveMiniSharedFault} from '../domain/miniSharedTechBase.ts';
import {listMiniSharedOrientations} from '../domain/miniSharedTechBaseOrientations.ts';
import {miniDiagnosticEvidence,validOfflineEvidence,buildMiniHistoryWindow,MINI_HISTORY_WINDOW,type MiniHistoryRow} from '../domain/miniDiagnosticEvidence.ts';
import { registerMiniJourney } from './miniJourney.ts';
import { registerTrailers,listTrailers,accessibleTrailer } from './garageTrailers.ts';

const digest=(token:string)=>createHash('sha256').update(token).digest('hex');
const enabled=()=>!config.sandboxInstance&&process.env.MINI_SUBSCRIPTIONS_ENABLED==='true';
const requireEnabled=()=>{if(!enabled())throw forbidden('Mini subscriptions disabled');};
const miniSharedTechBaseEnabled=()=>process.env.MINI_TECHBASE_SHARED_ENABLED==='true';
const materialPilotEnabled=()=>process.env.MINI_TECHBASE_MATERIAL_PILOT_ENABLED==='true';
const selectorFields=['make','model','ecu','code','version'] as const;
const vehicleSelector=z.string().trim().min(1).max(64).regex(/^[\p{L}\p{N} ._-]+$/u);
const miniOrientationSelector=z.object({make:vehicleSelector,model:vehicleSelector}).strict();
const miniFaultSelector=z.object({make:vehicleSelector,model:vehicleSelector,ecu:z.string().regex(/^[a-z0-9]{1,12}$/i),
  code:z.string().regex(/^[a-z0-9]{4,12}$/i),version:z.string().regex(/^r[1-9]\d{0,5}$/),
  year:z.string().regex(/^\d{4}$/).transform(Number).pipe(z.number().int().min(1900).max(2100)).optional()}).strict();
const label=z.string().max(120).refine(v=>!/[\u0000-\u001f\u007f]/.test(v));
export const privateReport=z.object({
  id:z.string().uuid(),accountId:z.string().uuid(),
  observedAt:z.number().int().min(0).max(4102444800000),
  vehicle:z.enum(['TRUCK','TRAILER']),maker:label,model:label,blockLabel:label,part:label,
  garageVehicleId:z.string().uuid().optional(),
  garageTrailerId:z.string().uuid().optional(),
  diagnosticOrderId:z.string().uuid().optional(),
  route:z.enum(['TRUCK_PORT','TRAILER_FRONT','TRAILER_SIDE','TRAILER_DIRECT','TRUCK_UNKNOWN','TRAILER_UNKNOWN']),
  format:z.enum(['J1939_DM1','J1939_DM2','J1939_CAPTURE','CAN_ENVELOPE_J1939','CAN_ENVELOPE_UDS','CAN_WINDOW_J1939','CAN_WINDOW_UDS','J1939_INVENTORY','J1587','UDS','UDS_ISOTP','UDS_IDENTITY','KWP','KWP_TRACE','KWP_PASSIVE','UNKNOWN']),
  origin:z.enum(['UNKNOWN','TRAKSOS','AUTOCOM']),
  outcome:z.enum(['DECODED','PARTIAL','REJECTED','UNRECOGNIZED']),
  kind:z.enum(['OFFLINE_IMPORT','LIVE_READ']),
  diagnosticEvidence:miniDiagnosticEvidence.optional(),
  details:z.array(z.string().max(8192)).max(2048),
  apkVersion:z.number().int().min(1).max(2147483647),
  location:z.object({lat:z.number().min(-90).max(90),lon:z.number().min(-180).max(180),
    capturedAt:z.number().int().min(0).max(4102444800000),accuracyM:z.number().min(0).max(100000)}).strict().nullable()
}).strict().superRefine((v,ctx)=>{
  if(v.kind==='LIVE_READ'&&(v.diagnosticEvidence||v.location||v.diagnosticOrderId||v.part||v.origin!=='AUTOCOM'||
      v.format!=='UNKNOWN'||!v.details.length||v.route!==(v.vehicle==='TRUCK'?'TRUCK_PORT':'TRAILER_FRONT')))
    ctx.addIssue({code:z.ZodIssueCode.custom,message:'Invalid live summary'});
  if(v.diagnosticEvidence&&(v.outcome!=='DECODED'||!validOfflineEvidence(v.diagnosticEvidence,v.observedAt,v.format)))
    ctx.addIssue({code:z.ZodIssueCode.custom,message:'Invalid structured offline evidence'});
  const allowed=v.route==='TRUCK_PORT'||(v.route==='TRAILER_FRONT'&&['UDS','UDS_IDENTITY','UDS_ISOTP','CAN_ENVELOPE_UDS','CAN_WINDOW_UDS','UNKNOWN'].includes(v.format))||
    (v.route==='TRAILER_DIRECT'&&['UDS','UDS_IDENTITY','UDS_ISOTP','CAN_ENVELOPE_UDS','CAN_WINDOW_UDS','KWP','KWP_TRACE','KWP_PASSIVE','UNKNOWN'].includes(v.format))||
    (v.route==='TRAILER_SIDE'&&['UDS','UDS_IDENTITY','KWP','KWP_TRACE','KWP_PASSIVE','UNKNOWN'].includes(v.format))||
    (v.route.endsWith('_UNKNOWN')&&v.format==='UNKNOWN');
  if(!v.route.startsWith(v.vehicle+'_')||!allowed||Buffer.byteLength(JSON.stringify(v),'utf8')>480000)
    ctx.addIssue({code:z.ZodIssueCode.custom,message:'Invalid report scope or size'});
  if([v.garageVehicleId,v.garageTrailerId,v.diagnosticOrderId].filter(Boolean).length>1)ctx.addIssue({code:z.ZodIssueCode.custom,message:'Choose one association'});
  if(v.garageTrailerId&&v.vehicle!=='TRAILER')ctx.addIssue({code:z.ZodIssueCode.custom,message:'Trailer reference only for trailer'});
  if(v.garageVehicleId&&v.vehicle!=='TRUCK')ctx.addIssue({code:z.ZodIssueCode.custom,message:'Garage reference only for truck'});
  if(v.location&&Math.abs(v.location.capturedAt-v.observedAt)>30*60000)
    ctx.addIssue({code:z.ZodIssueCode.custom,message:'Location outside report time window'});
});
type Subscription={owner_id:string,account_id:string,expires_at:Date|string,revoked_at:Date|string|null,key_hash:string|null};
const active=(s:Subscription|null,now=Date.now())=>!!s&&!s.revoked_at&&new Date(s.expires_at).getTime()>now;
const metadata=(s:Subscription|null)=>s?{accountId:s.account_id,expiresAt:new Date(s.expires_at).getTime(),active:active(s),hasKey:!!s.key_hash}:null;
async function credential(q:Queryable,c:Ctx):Promise<Subscription>{
  const k=c.headers['x-mini-subscription-key'];
  if(typeof k!=='string'||! /^[0-9a-f]{64}$/.test(k))throw forbidden();
  // Lock the account first, consistent with the privacy erasure transaction.
  const owner=await q.one<{owner_id:string}>('select owner_id from mini_subscriptions where key_hash=$1',[digest(k)]);
  if(!owner)throw forbidden();
  const user=await q.one('select id from users where id::text=$1 and status=\'active\' and deleted_at is null for update',[owner.owner_id]);
  if(!user)throw forbidden();
  const s=await q.one<Subscription>('select * from mini_subscriptions where owner_id=$1 and key_hash=$2 for update',[owner.owner_id,digest(k)]);
  if(!s||s.revoked_at)throw forbidden();
  return s;
}
// Same scope as ProfilesService. Never grant a master broad access to customer fleets.
type GarageVehicle={id:string,brand:string,model:string|null,plate:string|null,year:number|null};
async function miniGarage(q:Queryable,userId:string,offset=0,limit=100,vehicleId:string|null=null):Promise<GarageVehicle[]>{
  return q.query<GarageVehicle>(`select v.id,v.brand,v.model,v.plate,v.year from vehicles v join users u on u.id::text=$1
    where u.status='active' and u.deleted_at is null and
      ((u.owner_id is null and v.owner_id=u.id) or (u.owner_id=v.owner_id and v.driver_id=u.id))
    and ($2::uuid is null or v.id=$2::uuid)
    order by v.created_at,v.id limit $3 offset $4`,[userId,vehicleId,limit,offset]);
}
async function accessibleGarageVehicle(q:Queryable,userId:string,vehicleId:string):Promise<boolean>{
  return !!await q.one(`select v.id from vehicles v join users u on u.id::text=$1
    where v.id::text=$2 and u.status='active' and u.deleted_at is null and
      ((u.owner_id is null and v.owner_id=u.id) or (u.owner_id=v.owner_id and v.driver_id=u.id))`,[userId,vehicleId]);
}
type MiniOrder={id:string,number:string,brand:string|null,model:string|null,status:string};
async function miniOrders(q:Queryable,userId:string):Promise<MiniOrder[]>{
  return q.query<MiniOrder>(`select o.id,o.number::text as number,o.brand,o.model,o.status from orders o
    join users u on u.id=o.performer_id
    where u.id::text=$1 and u.status='active' and u.deleted_at is null and 'master'=any(u.roles)
      and o.status in ('accepted','en_route','arrived','working','awaiting_confirmation')
    order by o.created_at desc,o.id limit 100`,[userId]);
}
// Recheck current assignment at delayed upload. Completed work is allowed;
// cancelled or reassigned orders are not. Never expose customer contact/location.
async function accessibleMiniOrder(q:Queryable,userId:string,orderId:string):Promise<boolean>{
  return !!await q.one(`select o.id from orders o join users u on u.id=o.performer_id
    where o.id::text=$2 and u.id::text=$1 and u.status='active' and u.deleted_at is null
      and 'master'=any(u.roles) and o.status in ('accepted','en_route','arrived','working','awaiting_confirmation','completed')`,[userId,orderId]);
}
const miniHistoryScope=z.object({vehicleId:z.string().uuid().optional(),trailerId:z.string().uuid().optional(),orderId:z.string().uuid().optional()}).strict()
 .refine(v=>[v.vehicleId,v.trailerId,v.orderId].filter(Boolean).length===1,'Select one vehicle, trailer or order');
async function ownMiniHistorySummary(q:Queryable,userId:string,scope:z.infer<typeof miniHistoryScope>){
 if(scope.trailerId&&!await accessibleTrailer(q,userId,scope.trailerId,true))throw notFound('Прицеп недоступен');
 if(scope.orderId&&!await accessibleMiniOrder(q,userId,scope.orderId))throw notFound('Заявка недоступна');
 if(scope.vehicleId&&!await accessibleGarageVehicle(q,userId,scope.vehicleId))throw notFound('Машина недоступна');
 const rows=await q.query<MiniHistoryRow>(`select id::text,observed_at,payload->>'route' as route,
   payload->'diagnosticEvidence' as evidence from mini_private_reports
   where owner_id=$1 and payload ? 'diagnosticEvidence'
   and ($2::text is null or garage_vehicle_id=$2)
   and ($3::uuid is null or garage_trailer_id=$3)
   and ($4::text is null or diagnostic_order_id=$4)
   order by observed_at desc,id desc limit $5`,[userId,scope.vehicleId??null,scope.trailerId??null,scope.orderId??null,MINI_HISTORY_WINDOW+1]);
 return buildMiniHistoryWindow(rows);
}
function historyScope(c:Ctx){
 return parse(miniHistoryScope,{vehicleId:c.query.get('vehicleId')??undefined,trailerId:c.query.get('trailerId')??undefined,orderId:c.query.get('orderId')??undefined});
}
export function registerMiniSubscriptions(r:Router,db:Db){
  registerMiniSharing(r,db,enabled);
  registerTrailers(r,db);
  registerMiniJourney(r,db,async(q,c)=>{
    requireEnabled();
    const sub=await credential(q,c);
    if(!active(sub))throw forbidden();
    return sub;
  },enabled);
  const mobileOffset=(c:Ctx)=>parse(z.string().regex(/^(0|[1-9]\d{0,5})$/).transform(Number).pipe(z.number().max(100000)),c.query.get('offset')??'0');
  r.get('/api/mini/trailers',false,async(c:Ctx)=>{
    requireEnabled();
    return db.tx(async(q)=>{const sub=await credential(q,c);if(!active(sub))throw forbidden('Нет действующей подписки');const offset=mobileOffset(c);
      const rows=await listTrailers(q,sub.owner_id);
      return {accountId:sub.account_id,items:rows.slice(offset,offset+100).map(t=>({id:t.id,brand:t.brand,model:t.model,plate:t.plate,year:t.year})),nextOffset:rows.length>offset+100?offset+100:null};});
  });
  r.get('/api/mini/orders',false,async(c:Ctx)=>{
    requireEnabled();
    return db.tx(async(q)=>{const sub=await credential(q,c);if(!active(sub))throw forbidden('Нет действующей подписки');return {accountId:sub.account_id,items:await miniOrders(q,sub.owner_id)};});
  });
  r.get('/api/me/mini-history-summary',true,async(c:AuthedCtx)=>ownMiniHistorySummary(db,c.user.id,historyScope(c)));
  r.get('/api/mini/history-summary',false,async(c:Ctx)=>{
    requireEnabled();
    const scope=historyScope(c);
    return db.tx(async(q)=>{
      const sub=await credential(q,c);if(!active(sub))throw forbidden('Нет действующей подписки');
      return {accountId:sub.account_id,...await ownMiniHistorySummary(q,sub.owner_id,scope)};
    });
  });
  r.get('/api/me/mini-garage',true,async(c:AuthedCtx)=>{
    const vehicleId=c.query.has('vehicleId')?parse(z.string().uuid(),c.query.get('vehicleId')):null;
    if(vehicleId&&c.query.has('offset'))throw bad('mini_garage_filter');
    const offset=c.query.has('offset')?parse(z.string().regex(/^(0|[1-9]\d{0,5})$/).transform(Number).pipe(z.number().max(100000)),c.query.get('offset')):0;
    if(vehicleId){
      const items=await miniGarage(db,c.user.id,0,1,vehicleId);
      if(!items.length)throw notFound('Машина недоступна');
      return {items,nextOffset:null};
    }
    const rows=await miniGarage(db,c.user.id,offset,101);
    return {items:rows.slice(0,100),nextOffset:rows.length>100&&offset+100<=100000?offset+100:null};
  });
  r.get('/api/mini/garage',false,async(c:Ctx)=>{
    requireEnabled();
    return db.tx(async(q)=>{const sub=await credential(q,c);if(!active(sub))throw forbidden('Нет действующей подписки');const offset=mobileOffset(c);
      const rows=await miniGarage(q,sub.owner_id,offset,101);
      return {accountId:sub.account_id,items:rows.slice(0,100),nextOffset:rows.length>100?offset+100:null};});
  });
  r.get('/api/admin/mini-subscriptions/:id',['admin'],async(c:AuthedCtx)=>metadata(await db.one<Subscription>('select * from mini_subscriptions where owner_id=$1',[c.params.id])));
  // Explicit expiry, not an additive operation: a retried grant cannot double the term.
  r.post('/api/admin/mini-subscriptions/:id',['admin'],async(c:AuthedCtx)=>{
    requireEnabled();
    const b=parse(z.object({expiresAt:z.number().int().min(0).max(4102444800000)}).strict(),c.body);
    if(b.expiresAt<=Date.now()||b.expiresAt>Date.now()+731*86400000)throw bad('mini_expiry');
    return db.tx(async(q)=>{
      const u=await q.one('select id from users where id::text=$1 and status=\'active\' and deleted_at is null for update',[c.params.id]);
      if(!u)throw notFound('Аккаунт не найден');
      const s=await q.one<Subscription>(`insert into mini_subscriptions(owner_id,account_id,expires_at) values($1,$2,$3)
        on conflict(owner_id) do update set expires_at=excluded.expires_at,revoked_at=null,updated_at=now() returning *`,
        [c.params.id,randomUUID(),new Date(b.expiresAt)]);
      await q.query('insert into audit_log(actor_id,action,target,data) values($1,$2,$3,$4)',[c.user.id,'mini.subscription.grant',c.params.id,{expiresAt:b.expiresAt}]);
      return metadata(s);
    });
  });
  r.post('/api/admin/mini-subscriptions/:id/revoke',['admin'],async(c:AuthedCtx)=>{
    requireEnabled();
    await db.tx(async(q)=>{
      await q.query('update mini_subscriptions set revoked_at=now(),key_hash=null,updated_at=now() where owner_id=$1',[c.params.id]);
      await q.query('insert into audit_log(actor_id,action,target,data) values($1,$2,$3,$4)',[c.user.id,'mini.subscription.revoke',c.params.id,{}]);
    });
    return {ok:true};
  });
  r.get('/api/me/mini-subscription',true,async(c:AuthedCtx)=>metadata(await db.one<Subscription>('select * from mini_subscriptions where owner_id=$1',[c.user.id])));
  r.post('/api/me/mini-subscription/key',true,async(c:AuthedCtx)=>{
    requireEnabled();
    return db.tx(async(q)=>{
      const u=await q.one('select id from users where id::text=$1 and status=\'active\' and deleted_at is null for update',[c.user.id]);
      if(!u)throw forbidden();
      const s=await q.one<Subscription>('select * from mini_subscriptions where owner_id=$1 for update',[c.user.id]);
      if(!s||!active(s))throw forbidden('Нет действующей подписки');
      const token=randomBytes(32).toString('hex');
      await q.query('update mini_subscriptions set key_hash=$2,updated_at=now() where owner_id=$1',[c.user.id,digest(token)]);
      return {token,accountId:s.account_id,expiresAt:new Date(s.expires_at).getTime()};
    });
  });
  // Explicit opt-in, read-only pilot. A subscription alone does not grant professional access.
  // Read the same versioned material used by the web; never duplicate content or invent a DTC.
  const withTechBaseMaster=async<T>(c:Ctx,read:(roles:string[],sub:Subscription,q:Queryable)=>T)=>{
    requireEnabled();
    if(!materialPilotEnabled())throw forbidden('Mini TechBase pilot disabled');
    return db.tx(async(q)=>{
      const sub=await credential(q,c);
      if(!active(sub))throw forbidden('Нет действующей подписки');
      const user=await q.one<{roles:string[]}>("select roles from users where id::text=$1 and status='active' and deleted_at is null",[sub.owner_id]);
      if(!user||!Array.isArray(user.roles)||!techBaseAudience(user.roles).includes('master'))throw forbidden();
      return read(user.roles,sub,q);
    });
  };
  r.get('/api/mini/techbase/offline-dtc',false,async(c:Ctx)=>{
    requireEnabled();
    if(process.env.MINI_TECHBASE_OFFLINE_DTC_ENABLED!=='true')throw notFound('Офлайн-пакеты ещё недоступны');
    return db.tx(async(q)=>{
      const sub=await credential(q,c);
      if(!active(sub))throw forbidden('Нет действующей подписки');
      const user=await q.one<{roles:string[]}>("select roles from users where id::text=$1 and status='active' and deleted_at is null",[sub.owner_id]);
      if(!user||!Array.isArray(user.roles)||!techBaseAudience(user.roles).includes('driver'))throw forbidden();
      const scope=parseMiniOfflineDtcScope(c.query);
      try{
        const rows=await readPublishedDtc(q,user.roles,{audience:'driver',vehicle:scope,exactOfflineVehicle:true});
        return buildMiniOfflineDtcPack(rows,scope,sub.account_id,Math.min(new Date(sub.expires_at).getTime(),Date.now()+OFFLINE_TTL_MS));
      }catch(e){
        if(e instanceof OfflineDtcSourceOverflow)throw conflict('mini_offline_pack_size','Пакет превышает размер для офлайн-загрузки');
        throw e;
      }
    });
  });
  r.get('/api/mini/techbase/structure',false,async(c:Ctx)=>withTechBaseMaster(c,(roles,sub)=>{
    if(!miniSharedTechBaseEnabled())throw notFound('Структура ТехБазы ещё недоступна');
    if([...c.query.keys()].length)throw bad('Структура не принимает параметры');
    const entries=techBaseDirectoryForRoles(roles,'master');
    const directory=makeTechFolderDirectory(entries);
    const titles=new Map(entries.map(entry=>[entry.id,entry.title]));
    return {accountId:sub.account_id,...directory,placements:directory.placements.map(placement=>({
      ...placement,title:titles.get(placement.ref.id),
    }))};
  }));
  r.get('/api/mini/techbase/dtc',false,async(c:Ctx)=>withTechBaseMaster(c,async(roles,sub,dbq)=>{
    if(!miniSharedTechBaseEnabled())throw notFound('Поиск кодов ТехБазы ещё недоступен');
    const allowed=new Set(['code','spn','fmi','kind','make','model','year','generation','variant','page']);
    if([...c.query.keys()].some(key=>!allowed.has(key))||
      !['code','spn'].some(key=>c.query.get(key)?.trim()))
      throw bad('validation','Укажите точный код или SPN');
    const q=new URLSearchParams(c.query);
    q.set('audience','master');
    const payload=await searchTechBaseDtc(dbq,roles,q);
    return {accountId:sub.account_id,page:payload.page,hasMore:payload.hasMore,total:payload.total,
      records:payload.records.map(record=>({
        protocol:record.protocol,make:record.make,ecu:record.ecu,code:record.code,
        title:(record.title_ru??record.title_en).replace(/\s+/gu,' ').trim().slice(0,500),
        materials:(record.relatedMaterials??[]).filter(m=>m.version==='r1'),
      }))};
  }));
  r.get('/api/mini/techbase/materials/:id/:version',false,async(c:Ctx)=>withTechBaseMaster(c,(roles,sub)=>{
    const legacy=c.params.id==='maz-dch8167-1-can-reference'&&c.params.version==='r1';
    if(!legacy&&!miniSharedTechBaseEnabled())throw notFound('Материал этой версии недоступен');
    const material=techBaseIllustratedVersionForRoles(roles,'master',c.params.id,c.params.version);
    if(!material||material.illustratedMaterial.status!=='approved'||!material.illustratedMaterial.notes)
      throw notFound('Материал этой версии недоступен');
    return {accountId:sub.account_id,material};
  }));
  r.get('/api/mini/techbase/materials/:id/:version/illustration',false,async(c:Ctx)=>withTechBaseMaster(c,async(roles,sub)=>{
    if(!miniSharedTechBaseEnabled())throw notFound('Иллюстрация недоступна');
    const material=techBaseIllustratedVersionForRoles(roles,'master',c.params.id,c.params.version);
    const figure=material?.illustratedMaterial;
    if(!material||figure?.status!=='approved'||!figure.placementSketch||!figure.notes)throw notFound('Иллюстрация этой версии недоступна');
    const key=miniSharedIllustrationKey(material.id,material.version,figure.placementSketch);
    const svg=key?await readMiniTechBaseIllustration(key,material.version):null;
    if(!svg)throw notFound('Иллюстрация этой версии недоступна');
    return {accountId:sub.account_id,id:material.id,version:material.version,format:'svg-panels-v1',svg};
  }));
  r.get('/api/mini/techbase/orientations',false,async(c:Ctx)=>withTechBaseMaster(c,async(roles,sub)=>{
    if(!miniSharedTechBaseEnabled())throw notFound('Поиск схем ещё недоступен');
    if([...c.query.keys()].some(key=>key!=='make'&&key!=='model')||c.query.getAll('make').length!==1||c.query.getAll('model').length!==1)
      throw bad('Укажите одну марку и модель');
    const selector=parse(miniOrientationSelector,{make:c.query.get('make'),model:c.query.get('model')});
    return {accountId:sub.account_id,...selector,items:await listMiniSharedOrientations(roles,selector)};
  }));
  r.get('/api/mini/techbase/fault',false,async(c:Ctx)=>withTechBaseMaster(c,(roles,sub)=>{
    if(!miniSharedTechBaseEnabled())throw notFound('Поиск подробностей ещё недоступен');
    if([...c.query.keys()].some(key=>key!=='year'&&!selectorFields.some(field=>field===key))||
      selectorFields.some(key=>c.query.getAll(key).length!==1)||c.query.getAll('year').length>1)
      throw bad('Укажите одну марку, модель, ЭБУ, код, версию и при наличии год');
    const selector=parse(miniFaultSelector,{...Object.fromEntries(selectorFields.map(key=>[key,c.query.get(key)])),
      year:c.query.get('year')??undefined});
    const result=resolveMiniSharedFault(roles,selector);
    if(result.kind==='ambiguous')throw conflict('Найдено несколько точных карточек; проверьте исполнение');
    if(result.kind==='not-found')throw notFound('Нет подтверждённой карточки для выбранного ЭБУ и версии');
    return {accountId:sub.account_id,material:result.material,matchScope:result.kind,requestedYear:selector.year??null};
  }));
  r.get('/api/mini/subscription',false,async(c:Ctx)=>{
    requireEnabled();
    return db.tx(async(q)=>{
      const sub=await credential(q,c);
      const info=metadata(sub);
      if(c.query.get('capabilities')!=='diagnostics')return info;
      // The subscription belongs to a verified, locked account. Do not send its role list.
      const user=await q.one<{roles:string[]}>("select roles from users where id::text=$1 and status='active' and deleted_at is null",[sub.owner_id]);
      const manualDiagnostics=active(sub) && Array.isArray(user?.roles) && user?.roles.includes('master')===true;
      return {...info,manualDiagnostics,liveReports:true};
    });
  });
  r.post('/api/mini/private-reports',false,async(c:Ctx)=>{
    requireEnabled();
    const report=parse(privateReport,c.body);
    if(report.observedAt>Date.now()+86400000)throw bad('mini_report_future');
    return db.tx(async(q)=>{
      const s=await credential(q,c);
      if(report.accountId!==s.account_id)throw forbidden();
      const old=await q.one<{same:boolean}>('select payload=$3::jsonb as same from mini_private_reports where owner_id=$1 and id=$2',[s.owner_id,report.id,JSON.stringify(report)]);
      if(old){if(!old.same)throw conflict('mini_report_conflict');return {accepted:report.id};}
      // Timestamp is declared by the phone, not verified evidence of a scan.
      if(report.observedAt>new Date(s.expires_at).getTime())throw forbidden('Подписка истекла на момент записи');
      const count=await q.one<{n:string}>("select count(*) as n from mini_private_reports where owner_id=$1 and received_at>=now()-interval '24 hours'",[s.owner_id]);
      if(Number(count?.n??0)>=500)throw new HttpError(429,'mini_report_quota');
      // A stale or forged reference never drops the report or discloses another vehicle.
      const garageId=report.garageVehicleId&&await accessibleGarageVehicle(q,s.owner_id,report.garageVehicleId)?report.garageVehicleId:null;
      const orderId=report.diagnosticOrderId&&await accessibleMiniOrder(q,s.owner_id,report.diagnosticOrderId)?report.diagnosticOrderId:null;
      const trailerId=report.garageTrailerId&&await accessibleTrailer(q,s.owner_id,report.garageTrailerId)?report.garageTrailerId:null;
      await q.query('insert into mini_private_reports(owner_id,id,observed_at,payload,garage_vehicle_id,diagnostic_order_id,garage_trailer_id) values($1,$2,$3,$4::jsonb,$5,$6,$7)',[s.owner_id,report.id,new Date(report.observedAt),JSON.stringify(report),garageId,orderId,trailerId]);
      return {accepted:report.id};
    });
  });
  r.get('/api/me/mini-reports',true,async(c:AuthedCtx)=>{
    const at=c.query.get('beforeAt'),id=c.query.get('beforeId');
    const vehicleId=c.query.has('vehicleId')?parse(z.string().uuid(),c.query.get('vehicleId')):null;
    const orderId=c.query.has('orderId')?parse(z.string().uuid(),c.query.get('orderId')):null;
    const trailerId=c.query.has('trailerId')?parse(z.string().uuid(),c.query.get('trailerId')):null;
    if([vehicleId,orderId,trailerId].filter(Boolean).length>1)throw bad('mini_filter');
    if(trailerId&&!await accessibleTrailer(db,c.user.id,trailerId,true))throw notFound('Прицеп недоступен');
    if(orderId&&!await accessibleMiniOrder(db,c.user.id,orderId))throw notFound('Заявка недоступна');
    if(vehicleId&&!await accessibleGarageVehicle(db,c.user.id,vehicleId))throw notFound('Машина недоступна');
    if((at===null)!==(id===null))throw bad('mini_cursor');
    const before=at===null?null:parse(z.string().datetime({offset:true}),at);
    const beforeId=id===null?null:parse(z.string().uuid(),id);
    const rows=await db.query<{id:string,observed_at:Date|string,received_at:Date|string,payload:unknown,garage_vehicle_id:string|null,diagnostic_order_id:string|null,garage_trailer_id:string|null,shared:boolean}>(
      `select id,observed_at,received_at,payload,garage_vehicle_id,diagnostic_order_id,garage_trailer_id,
        exists(select 1 from mini_shared_reports s where s.sender_id=mini_private_reports.owner_id and s.report_id=mini_private_reports.id) as shared
        from mini_private_reports where owner_id=$1
        and ($4::text is null or garage_vehicle_id=$4)
        and ($5::text is null or diagnostic_order_id=$5)
        and ($6::uuid is null or garage_trailer_id=$6)
        and ($2::timestamptz is null or (observed_at,id)<($2::timestamptz,$3::uuid))
        order by observed_at desc,id desc limit 21`,[c.user.id,before,beforeId,vehicleId,orderId,trailerId]);
    const items=rows.slice(0,20),last=items.at(-1);
    return {items,next:rows.length>20&&last?{beforeAt:new Date(last.observed_at).toISOString(),beforeId:last.id}:null};
  });
  r.delete('/api/me/mini-reports/:id',true,async(c:AuthedCtx)=>{
    const id=parse(z.string().uuid(),c.params.id);
    await db.query('delete from mini_private_reports where owner_id=$1 and id=$2',[c.user.id,id]);
    return {ok:true};
  });
}
