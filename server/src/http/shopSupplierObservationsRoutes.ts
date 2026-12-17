import {createHash} from 'node:crypto';
import {z} from 'zod';
import type {Db} from '../db/index.ts';
import {bad,conflict,notFound,parse,type Router,type AuthedCtx} from './router.ts';

const code=z.string().regex(/^[a-z][a-z0-9_-]{1,39}$/);
const uuid=z.string().uuid();
const short=(max:number)=>z.string().trim().min(1).max(max);
const registration=z.object({code,name:short(120).min(2)}).strict();
const observation=z.object({
  observationId:uuid,
  supplierCode:code,
  article:short(100),
  brand:short(80).nullable().optional(),
  warehouse:short(160).nullable().optional(),
  priceKopecks:z.number().int().min(1).max(1_000_000_000).nullable(),
  availability:z.enum(['unknown','reported_available','reported_unavailable']),
  observedAt:z.string().datetime({offset:true}),
  sourceNote:short(500).min(3),
}).strict();
const fields=`id,product_id as "productId",supplier_code as "supplierCode",
  supplier_article as article,supplier_brand as brand,warehouse,
  price_kopecks as "priceKopecks",availability,observed_at as "observedAt",
  source_note as "sourceNote",recorded_at as "recordedAt"`;

/** Internal observations, NOT verified live offers, stock or ETA.
 * Keep existing Autokontinent SKU mapping and client catalog independent.
 */
export function registerShopSupplierObservationsRoutes(r:Router,db:Db){
  r.get('/api/admin/shop/suppliers',['admin'],async()=>({
    items:await db.query('select code,name from shop_suppliers order by code limit 501'),
    liveOffers:false,automaticOrders:false,currency:'RUB',
  }));
  r.post('/api/admin/shop/suppliers',['admin'],async(c:AuthedCtx)=>{
    const b=parse(registration,c.body);
    return db.tx(async q=>{
      const created=await q.one<{code:string;name:string}>(
        'insert into shop_suppliers(code,name) values($1,$2) on conflict do nothing returning code,name',[b.code,b.name]);
      if(!created){
        const previous=await q.one<{code:string;name:string}>('select code,name from shop_suppliers where code=$1',[b.code]);
        if(!previous||previous.name!==b.name)throw conflict('supplier_code_exists','Код уже используется другим поставщиком');
        return previous;
      }
      await q.query('insert into audit_log(actor_id,action,target,data) values($1,$2,$3,$4)',
        [c.user.id,'shop.supplier_register',b.code,{name:b.name}]);
      return created;
    });
  });
  r.get('/api/admin/shop/products/:id/supplier-observations',['admin'],async(c:AuthedCtx)=>{
    const productId=parse(uuid,c.params.id);
    const raw=c.query.get('supplier');
    const supplier=raw===null?null:parse(code,raw);
    const before=c.query.get('before');
    const cursor=before===null?null:parse(uuid,before);
    if(!await db.one('select id from shop_products where id=$1',[productId]))throw notFound('Товар не найден');
    if(cursor&&!await db.one(`select id from shop_supplier_observations
      where id=$1 and product_id=$2 and ($3::text is null or supplier_code=$3)`,[cursor,productId,supplier]))
      throw bad('bad_observation_cursor','Обновите историю с начала');
    const rows=await db.query<{id:string}>(`select ${fields} from shop_supplier_observations
      where product_id=$1 and ($2::text is null or supplier_code=$2)
      and ($3::uuid is null or (observed_at,id)<(select observed_at,id from shop_supplier_observations where id=$3))
      order by observed_at desc,id desc limit 51`,[productId,supplier,cursor]);
    const items=rows.slice(0,50);
    return {items,next:rows.length>50?items[items.length-1].id:null,currency:'RUB',liveOffers:false};
  });
  r.post('/api/admin/shop/products/:id/supplier-observations',['admin'],async(c:AuthedCtx)=>{
    const productId=parse(uuid,c.params.id).toLowerCase();
    const b=parse(observation,c.body);
    const time=new Date(b.observedAt);
    if(!Number.isFinite(time.getTime())||time.getTime()>Date.now())
      throw bad('bad_observation_time','Укажите фактическое время наблюдения, не в будущем');
    const observedAt=time.toISOString();
    const hash=createHash('sha256').update(JSON.stringify({
      productId,supplierCode:b.supplierCode,article:b.article,brand:b.brand??null,
      warehouse:b.warehouse??null,priceKopecks:b.priceKopecks,availability:b.availability,
      observedAt,sourceNote:b.sourceNote,
    })).digest('hex');
    return db.tx(async q=>{
      if(!await q.one('select id from shop_products where id=$1 for update',[productId]))throw notFound('Товар не найден');
      if(!await q.one('select code from shop_suppliers where code=$1',[b.supplierCode]))throw bad('unknown_supplier','Поставщик не зарегистрирован');
      const created=await q.one(`insert into shop_supplier_observations
        (id,product_id,supplier_code,supplier_article,supplier_brand,warehouse,price_kopecks,availability,observed_at,source_note,request_hash)
        values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
        on conflict(id) do nothing returning ${fields}`,
        [b.observationId,productId,b.supplierCode,b.article,b.brand??null,b.warehouse??null,b.priceKopecks,b.availability,observedAt,b.sourceNote,hash]);
      if(!created){
        const previous=await q.one<{request_hash:string}>(`select request_hash from shop_supplier_observations where id=$1`,[b.observationId]);
        if(previous?.request_hash!==hash)throw conflict('observation_conflict','Ключ наблюдения уже использован для других данных');
        return q.one(`select ${fields} from shop_supplier_observations where id=$1 and product_id=$2`,[b.observationId,productId]);
      }
      await q.query('insert into audit_log(actor_id,action,target,data) values($1,$2,$3,$4)',
        [c.user.id,'shop.supplier_observation',productId,{observationId:b.observationId,supplierCode:b.supplierCode}]);
      return created;
    });
  });
}
