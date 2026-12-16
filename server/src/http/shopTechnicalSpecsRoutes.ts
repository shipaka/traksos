import {randomUUID} from 'node:crypto';
import type {Db} from '../db/index.ts';
import type {SettingsService} from '../services/settings.ts';
import {z} from 'zod';
import {shopTechnicalAttributes} from '../domain/shopTechnicalSpecs.ts';
import {type Router,type AuthedCtx,parse,notFound,conflict} from './router.ts';

const uuid=z.string().uuid();
const edit=z.object({expectedRevision:uuid.nullable(),attributes:shopTechnicalAttributes.nullable(),
 sourceNote:z.string().trim().min(3).max(500)}).strict();
type Row={revision:string;attributes:unknown;sourceNote:string;updatedAt:Date|string};
const cols='revision,attributes,source_note as "sourceNote",updated_at as "updatedAt"';
export function registerShopTechnicalSpecsRoutes(r:Router,db:Db,settings:SettingsService){
 r.get('/api/shop/products/:id/technical-specs',true,async(c:AuthedCtx)=>{
  const id=parse(uuid,c.params.id);
  if(!(await settings.get('shop')).enabled)return {enabled:false,attributes:null,compatibilityConfirmed:false};
  const item=await db.one<{attributes:unknown;updatedAt:Date|string|null}>(`select s.attributes,s.updated_at as "updatedAt" from shop_products p
    left join shop_product_technical_specs s on s.product_id=p.id where p.id=$1 and p.active=true`,[id]);
  if(!item)throw notFound('Товар не найден');
  // No supplier identifiers, internal source notes or guessed characteristics.
  return {enabled:true,attributes:item.attributes??null,updatedAt:item.updatedAt??null,compatibilityConfirmed:false};
 });
 r.get('/api/admin/shop/products/:id/technical-specs',['admin'],async(c:AuthedCtx)=>{
  const id=parse(uuid,c.params.id);
  if(!await db.one('select id from shop_products where id=$1',[id]))throw notFound('Товар не найден');
  return {item:await db.one<Row>(`select ${cols} from shop_product_technical_specs where product_id=$1`,[id])??null};
 });
 r.put('/api/admin/shop/products/:id/technical-specs',['admin'],async(c:AuthedCtx)=>{
  const id=parse(uuid,c.params.id),b=parse(edit,c.body);
  return db.tx(async q=>{
   // Same lock as identity changes and analogue verification.
   if(!await q.one('select id from shop_products where id=$1 for update',[id]))throw notFound('Товар не найден');
   const previous=await q.one<Row>(`select ${cols} from shop_product_technical_specs where product_id=$1`,[id]);
   if((previous?.revision??null)!==b.expectedRevision)throw conflict('technical_specs_changed','Характеристики изменились, обновите карточку');
   let item:Row|null=null;
   if(b.attributes){
    item=await q.one<Row>(`insert into shop_product_technical_specs(product_id,revision,attributes,source_note)
     values($1,$2,$3::jsonb,$4) on conflict(product_id) do update set
     revision=excluded.revision,attributes=excluded.attributes,source_note=excluded.source_note,updated_at=now()
     returning ${cols}`,[id,randomUUID(),JSON.stringify(b.attributes),b.sourceNote])??null;
   }else{
    await q.query('delete from shop_product_technical_specs where product_id=$1',[id]);
   }
   // Verified substitutes must be reviewed again after technical changes.
   await q.query('update shop_product_analogs set verified=false where (product_id=$1 or analog_id=$1) and verified=true',[id]);
   await q.query('insert into audit_log(actor_id,action,target,data) values($1,$2,$3,$4)',
    [c.user.id,'shop.technical_specs',id,{previousRevision:previous?.revision??null,revision:item?.revision??null,sourceNote:b.sourceNote}]);
   return {item};
  });
 });
}
