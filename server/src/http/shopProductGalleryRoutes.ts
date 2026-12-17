import {createHash,randomUUID} from 'node:crypto';
import type {Db} from '../db/index.ts';
import type {SettingsService} from '../services/settings.ts';
import {z} from 'zod';
import {normalizeGalleryPng} from '../domain/shopGalleryPng.ts';
import {type Router,type AuthedCtx,type Ctx,Raw,parse,bad,conflict,notFound} from './router.ts';

const uuid=z.string().uuid();
const upload=z.object({
 angle:z.enum(['front','rear','connector','marking','mounting','package','other']),
 imageDataUrl:z.string().max(2000022),
 sourceNote:z.string().trim().min(3).max(500),
 rightsNote:z.string().trim().min(3).max(500),
 rightsConfirmed:z.literal(true),
}).strict();
const review=z.object({expectedRevision:uuid,state:z.enum(['published','withdrawn']),identityConfirmed:z.boolean().default(false),rightsConfirmed:z.boolean().default(false)}).strict();
const adminCols='id,revision,angle,width,height,state,source_note as "sourceNote",rights_note as "rightsNote",created_at as "createdAt"';
const publicCols='g.id,g.angle,g.width,g.height';
export function registerShopProductGalleryRoutes(r:Router,db:Db,settings:SettingsService){
 r.get('/api/shop/products/:id/gallery',true,async(c:AuthedCtx)=>{
  const id=parse(uuid,c.params.id);
  if(!(await settings.get('shop')).enabled)return {enabled:false,items:[]};
  const items=await db.query(`select ${publicCols} from shop_product_gallery g join shop_products p on p.id=g.product_id
   where p.id=$1 and p.active=true and g.state='published' order by g.created_at,g.id`,[id]);
  return {enabled:true,items};
 });
 // A public image URL works in an ordinary img element. Check visibility
 // on every retrieval; never cache withdrawn material.
 r.get('/api/shop/products/:id/gallery/:imageId',false,async(c:Ctx)=>{
  const id=parse(uuid,c.params.id),imageId=parse(uuid,c.params.imageId);
  if(!(await settings.get('shop')).enabled)throw notFound();
  const item=await db.one<{image:Buffer}>(`select g.image from shop_product_gallery g join shop_products p on p.id=g.product_id
   where p.id=$1 and p.active=true and g.id=$2 and g.state='published'`,[id,imageId]);
  if(!item)throw notFound();
  return new Raw('image/png',item.image,{'cache-control':'no-store','x-content-type-options':'nosniff'});
 });
 r.get('/api/admin/shop/products/:id/gallery',['admin'],async(c:AuthedCtx)=>{
  const id=parse(uuid,c.params.id);
  if(!await db.one('select id from shop_products where id=$1',[id]))throw notFound('Товар не найден');
  return {items:await db.query(`select ${adminCols} from shop_product_gallery where product_id=$1 order by created_at,id`,[id])};
 });
 r.get('/api/admin/shop/products/:id/gallery/:imageId',['admin'],async(c:AuthedCtx)=>{
  const id=parse(uuid,c.params.id),imageId=parse(uuid,c.params.imageId);
  const item=await db.one<{image:Buffer}>('select image from shop_product_gallery where product_id=$1 and id=$2',[id,imageId]);
  if(!item)throw notFound();
  return new Raw('image/png',item.image,{'cache-control':'no-store','x-content-type-options':'nosniff'});
 });
 r.post('/api/admin/shop/products/:id/gallery',['admin'],async(c:AuthedCtx)=>{
  const id=parse(uuid,c.params.id),b=parse(upload,c.body);
  let normalized:ReturnType<typeof normalizeGalleryPng>;
  try{normalized=normalizeGalleryPng(b.imageDataUrl);}catch(e){throw bad('invalid_gallery_image',e instanceof Error?e.message:'Неверное изображение');}
  const digest=createHash('sha256').update(normalized.body).digest('hex');
  return db.tx(async q=>{
   if(!await q.one('select id from shop_products where id=$1 for update',[id]))throw notFound('Товар не найден');
   const previous=await q.one(`select ${adminCols} from shop_product_gallery where product_id=$1 and digest=$2`,[id,digest]);
   if(previous)throw conflict('duplicate_gallery_image','Такое изображение уже сохранено');
   const count=await q.one<{n:number}>('select count(*)::int as n from shop_product_gallery where product_id=$1',[id]);
   if((count?.n??0)>=12)throw bad('gallery_limit','До 12 изображений на товар');
   const imageId=randomUUID();
   const item=await q.one(`insert into shop_product_gallery(id,product_id,revision,angle,image,width,height,digest,source_note,rights_note)
    values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) returning ${adminCols}`,
    [imageId,id,randomUUID(),b.angle,normalized.body,normalized.width,normalized.height,digest,b.sourceNote,b.rightsNote]);
   await q.query('insert into audit_log(actor_id,action,target,data) values($1,$2,$3,$4)',
    [c.user.id,'shop.gallery_upload',imageId,{productId:id,angle:b.angle}]);
   return {item};
  });
 });
 r.put('/api/admin/shop/products/:id/gallery/:imageId',['admin'],async(c:AuthedCtx)=>{
  const id=parse(uuid,c.params.id),imageId=parse(uuid,c.params.imageId),b=parse(review,c.body);
  if(b.state==='published'&&(!b.identityConfirmed||!b.rightsConfirmed))throw bad('gallery_review_required','Подтвердите точный вариант детали и право публикации');
  return db.tx(async q=>{
   if(!await q.one('select id from shop_products where id=$1 for update',[id]))throw notFound();
   const previous=await q.one<{revision:string;state:string}>('select revision,state from shop_product_gallery where product_id=$1 and id=$2 for update',[id,imageId]);
   if(!previous)throw notFound();
   if(previous.revision!==b.expectedRevision)throw conflict('gallery_changed','Изображение изменилось, перечитайте карточку');
   const item=await q.one(`update shop_product_gallery set state=$3,revision=$4,reviewed_at=case when $3='published' then now() else null end
    where product_id=$1 and id=$2 returning ${adminCols}`,[id,imageId,b.state,randomUUID()]);
   await q.query('insert into audit_log(actor_id,action,target,data) values($1,$2,$3,$4)',
    [c.user.id,'shop.gallery_review',imageId,{productId:id,state:b.state}]);
   return {item};
  });
 });
 // Permanent deletion supports rights-holder removal and frees gallery capacity.
 r.post('/api/admin/shop/products/:id/gallery/:imageId/remove',['admin'],async(c:AuthedCtx)=>{
  const id=parse(uuid,c.params.id),imageId=parse(uuid,c.params.imageId);
  const b=parse(z.object({expectedRevision:uuid,reason:z.string().trim().min(3).max(500)}).strict(),c.body);
  return db.tx(async q=>{
   if(!await q.one('select id from shop_products where id=$1 for update',[id]))throw notFound();
   const item=await q.one('delete from shop_product_gallery where product_id=$1 and id=$2 and revision=$3 returning id',[id,imageId,b.expectedRevision]);
   if(!item)throw conflict('gallery_changed','Изображение уже изменено или удалено');
   await q.query('insert into audit_log(actor_id,action,target,data) values($1,$2,$3,$4)',
    [c.user.id,'shop.gallery_delete',imageId,{productId:id,reason:b.reason}]);
   return {deleted:true};
  });
 });
}
