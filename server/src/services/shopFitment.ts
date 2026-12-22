import {createHash} from 'node:crypto';
import {z} from 'zod';
import type {Db,Queryable} from '../db/index.ts';
import {bad,conflict,forbidden,notFound,parse,type AuthUser} from '../http/router.ts';

export type ShopTarget={kind:'vehicle'|'trailer';id:string};
const uuid=z.string().uuid();
const target=z.object({kind:z.enum(['vehicle','trailer']),id:uuid});
export async function resolveShopTarget(db:Queryable,user:AuthUser,params:URLSearchParams,
  booking:(id:string)=>Promise<{vehicleId?:string|null;garageTrailerId?:string|null}>) {
  const keys=['vehicleId','trailerId','bookingId'].filter(k=>params.has(k));
  if(!keys.length)return undefined;
  if(keys.length!==1||params.getAll(keys[0]).length!==1)throw bad('ambiguous_target','Выберите одну единицу техники');
  const id=parse(uuid,params.get(keys[0]));
  if(keys[0]==='bookingId'){
    const b=await booking(id); // existing booking ACL, never grant purchase rights
    if(b.vehicleId&&!b.garageTrailerId)return {kind:'vehicle',id:b.vehicleId} as const;
    if(b.garageTrailerId&&!b.vehicleId)return {kind:'trailer',id:b.garageTrailerId} as const;
    throw bad('unknown_target','Для этой заявки не удалось определить технику');
  }
  const trailer=keys[0]==='trailerId';
  const row=trailer
    ? !user.owner_id&&user.roles.includes('client')&&!user.roles.includes('driver')&&
      await db.one('select id from garage_trailers where owner_id=$1 and id=$2 and archived_at is null',[user.id,id])
    : await db.one('select id from vehicles where owner_id=$1 and id=$2 and ($3::uuid is null or driver_id=$3)',
        [user.owner_id??user.id,id,user.owner_id?user.id:null]);
  if(!row)throw forbidden('Техника недоступна в вашем кабинете');
  return {kind:trailer?'trailer':'vehicle',id} as ShopTarget;
}

export function fitColumn(t:ShopTarget){return t.kind==='vehicle'?'vehicle_id':'trailer_id';}
export async function matchedIds(q:Queryable,t:ShopTarget,ids:string[],lock=false){
  const rows=await q.query<{product_id:string}>(`select product_id from shop_fitments where ${fitColumn(t)}=$1
    and product_id=any($2::uuid[])${lock?' for share':''}`,[t.id,ids]);
  return new Set(rows.map(r=>r.product_id));
}

// Preview before a signed-in administrator confirms an evidence-backed link.
// A changed vehicle, product or earlier review makes an old preview unusable.
export async function reviewShopFitment(db:Db,user:AuthUser,body:unknown){
  if(!user.roles.includes('admin'))throw forbidden();
  const b=parse(z.object({target,productIds:z.array(uuid).min(1).max(100),
    original:z.boolean().default(false),action:z.enum(['preview','confirm','remove']),revision:z.string().length(64).optional(),
    evidence:z.string().trim().min(3).max(400).optional()}).strict(),body);
  const ids=[...new Set(b.productIds)].sort();
  const col=fitColumn(b.target);
  return db.tx(async q=>{
    const v=await q.one<any>(`select *,xmin::text as version from ${b.target.kind==='vehicle'?'vehicles':'garage_trailers'}
      where id=$1 ${b.target.kind==='trailer'?'and archived_at is null':''} for update`,[b.target.id]);
    if(!v)throw notFound('Карточка техники не найдена');
    const products=await q.query<{id:string;name:string;brand:string;article:string;version:string}>(
      'select id,name,brand,article,xmin::text as version from shop_products where id=any($1::uuid[]) order by id for update',[ids]);
    if(products.length!==ids.length)throw notFound('Товар не найден');
    const current=await q.query(`select product_id,is_original,evidence,reviewed_at from shop_fitments where ${col}=$1 and product_id=any($2::uuid[]) order by product_id for update`,[b.target.id,ids]);
    const specs=await q.query('select product_id,attributes from shop_product_technical_specs where product_id=any($1::uuid[]) order by product_id',[ids]);
    const revision=createHash('sha256').update(JSON.stringify([b.target,b.original,v.version,products,specs,current])).digest('hex');
    if(b.action==='preview')return {revision,vehicle:[v.brand,v.model,v.year].filter(Boolean).join(' '),
      vinEnd:v.vin?String(v.vin).slice(-6):null,products,current,specs};
    if(!b.evidence||b.revision!==revision)throw conflict('fitment_changed','Повторите сверку карточек и укажите источник');
    await q.query(`delete from shop_fitments where ${col}=$1 and product_id=any($2::uuid[])`,[b.target.id,ids]);
    if(b.action==='confirm'){
      if(products.some(p=>!p.article?.trim()||!p.brand?.trim()))throw bad('missing_identity','Заполните бренд и артикул каждой детали');
      await q.query(`insert into shop_fitments(${col},product_id,evidence,reviewed_by,is_original)
        select $1,id,$3,$4,$5 from unnest($2::uuid[]) as parts(id)`,[b.target.id,ids,b.evidence,user.id,b.original]);
    }
    await q.query('insert into audit_log(actor_id,action,target,data) values ($1,$2,$3,$4)',
      [user.id,'shop.fitment_'+b.action,b.target.id,{kind:b.target.kind,ids,original:b.original,evidence:b.evidence}]);
    return {ok:true,count:ids.length};
  });
}
