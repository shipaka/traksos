import {createHash,randomUUID} from 'node:crypto';
import type {Db,Queryable} from '../db/index.ts';
import {z} from 'zod';
import {normalizeGalleryPng} from '../domain/shopGalleryPng.ts';
import {type Router,type AuthedCtx,parse,bad,conflict,notFound,Raw} from './router.ts';

const uuid=z.string().uuid();
const upload=z.object({angle:z.enum(['front','rear','connector','marking','mounting','package','other']),
 imageDataUrl:z.string().max(800000),consentVersion:z.literal('buyer-photo-v1'),ownPhoto:z.literal(true),
 consentToPublish:z.literal(true),noPersonalData:z.literal(true)}).strict();
const decision=z.object({expectedRevision:uuid,decision:z.enum(['accepted','rejected']),
 identityConfirmed:z.boolean().default(false),rightsConfirmed:z.boolean().default(false),privacyConfirmed:z.boolean().default(false),
 reason:z.string().trim().min(3).max(500)}).strict();
const safeCols='id,product_id as "productId",revision,angle,width,height,state,created_at as "createdAt",reviewed_at as "reviewedAt"';
const productIdentity="jsonb_build_array(category,name,brand,article,is_kit,spec,description)";
const allowedRoles=['client','driver','master','tow','service'];
type Product={id:string;name:string;brand:string|null;article:string|null;identity:unknown[]};
type Order={id:string;client_id:string;created_by:string;status:string;vehicle_id:string|null;items:{productId:string;name:string;brand?:string|null;article?:string|null}[]};
type Submission={id:string;product_id:string;author_id:string;revision:string;state:string;gallery_id:string|null;identity:unknown[];angle:string;image:Buffer|null;width:number;height:number;digest:string};
async function receivedOrder(q:Queryable,user:AuthedCtx['user'],id:string){
 const actor=await q.one<{owner_id:string|null;roles:string[]}>("select owner_id,roles from users where id=$1 and status='active' and deleted_at is null for update",[user.id]);
 if(!actor||actor.owner_id!==(user.owner_id??null)||!actor.roles.some(r=>allowedRoles.includes(r)))throw notFound('Заказ недоступен');
 const o=await q.one<Order>('select id,client_id,created_by,status,vehicle_id,items from shop_orders where id=$1 for update',[id]);
 if(!o||o.created_by!==user.id||o.client_id!==(actor.owner_id??user.id))throw notFound('Заказ недоступен');
 if(actor.owner_id){
  if(!actor.roles.includes('driver')||!await q.one("select id from users where id=$1 and status='active' and deleted_at is null for share",[actor.owner_id]))throw notFound('Заказ недоступен');
  if(o.vehicle_id&&!await q.one('select id from vehicles where id=$1 and owner_id=$2 and driver_id=$3 for share',[o.vehicle_id,actor.owner_id,user.id]))throw notFound('Заказ недоступен');
 }
 if(o.status!=='done')throw conflict('photo_order_not_received','Фотографии доступны после получения заказа');
 return o;
}
export function registerShopBuyerPhotoRoutes(r:Router,db:Db){
 // Consent text is versioned; the client must show it before accepting.
 r.get('/api/shop/photo-submission-consent',true,()=>({
  version:'buyer-photo-v1',rewardEnabled:false,
  text:'Добровольно разрешаю TrakSOS безвозмездно хранить, проверять, технически обрабатывать и публиковать мой снимок в каталоге товара. Подтверждаю, что фотография моя, не содержит персональных данных и не нарушает чужих прав. Разрешение не является условием покупки. Его можно отозвать в кабинете; TrakSOS удалит снимок из своей галереи. Уже сохранённые другими людьми копии могут остаться.',
 }));
 // Own submissions remain reachable for withdrawal even after order access
 // changes. No other user's images, order details or author IDs are returned.
 r.get('/api/shop/photo-submissions/mine',true,async(c:AuthedCtx)=>{
  const cursor=c.query.get('after')?parse(uuid,c.query.get('after')):null;
  const items=await db.query<{id:string}>(`select ${safeCols} from shop_gallery_submissions where author_id=$1 and ($2::uuid is null or id>$2::uuid) order by id limit 51`,[c.user.id,cursor]);
  return {items:items.slice(0,50),next:items.length>50?items[49].id:null,rewardEnabled:false};
 });
 r.get('/api/shop/orders/:id/products/:productId/photo-submissions',true,async(c:AuthedCtx)=>{
  const id=parse(uuid,c.params.id),productId=parse(uuid,c.params.productId);
  return db.tx(async q=>{
   const order=await receivedOrder(q,c.user,id);
   if(!order.items.some(x=>x.productId===productId))throw notFound('Позиция не найдена');
   return {items:await q.query(`select ${safeCols} from shop_gallery_submissions where order_id=$1 and product_id=$2 and author_id=$3 order by created_at,id`,[id,productId,c.user.id]),rewardEnabled:false};
  });
 });
 r.post('/api/shop/orders/:id/products/:productId/photo-submissions',true,async(c:AuthedCtx)=>{
  const id=parse(uuid,c.params.id),productId=parse(uuid,c.params.productId),b=parse(upload,c.body);
  return db.tx(async q=>{
   const order=await receivedOrder(q,c.user,id),line=order.items.find(x=>x.productId===productId);
   if(!line)throw notFound('Позиция не найдена');
   const p=await q.one<Product>(`select id,name,brand,article,${productIdentity} as identity from shop_products where id=$1 for update`,[productId]);
   // Old orders without a confirmed article/brand are not enough to prove
   // which product was purchased. Do not silently attach a replacement SKU.
   if(!p||!line.article||!line.brand||p.article!==line.article||p.brand!==line.brand||p.name!==line.name)
    throw conflict('photo_product_changed','Артикул или вариант изменился. Обратитесь в поддержку для проверки');
   const limits=await q.one<{lineCount:number;pendingCount:number}>(`select
    count(*) filter(where order_id=$1 and product_id=$2)::int as "lineCount",
    count(*) filter(where state='pending')::int as "pendingCount"
    from shop_gallery_submissions where author_id=$3`,[id,productId,c.user.id]);
   if((limits?.lineCount??0)>=3||(limits?.pendingCount??0)>=20)throw bad('photo_submission_limit','До 3 снимков на позицию и 20 ожидающих проверки');
   let normalized:ReturnType<typeof normalizeGalleryPng>;
   try{normalized=normalizeGalleryPng(b.imageDataUrl);}catch(e){throw bad('invalid_gallery_image',e instanceof Error?e.message:'Неверное изображение');}
   const digest=createHash('sha256').update(normalized.body).digest('hex');
   if(await q.one('select id from shop_gallery_submissions where order_id=$1 and product_id=$2 and digest=$3',[id,productId,digest]))throw conflict('duplicate_gallery_image','Такой снимок уже отправлен');
   const item=await q.one(`insert into shop_gallery_submissions(id,order_id,product_id,author_id,revision,identity,angle,image,width,height,digest,consent_version)
    values($1,$2,$3,$4,$5,$6::jsonb,$7,$8,$9,$10,$11,$12) returning ${safeCols}`,
    [randomUUID(),id,productId,c.user.id,randomUUID(),JSON.stringify(p.identity),b.angle,normalized.body,normalized.width,normalized.height,digest,b.consentVersion]);
   return {item,rewardEnabled:false};
  });
 });
 // An author may revoke publication permission even after fleet access changes.
 r.post('/api/shop/photo-submissions/:id/withdraw',true,async(c:AuthedCtx)=>{
  const id=parse(uuid,c.params.id);
  return db.tx(async q=>{
   const hint=await q.one<{product_id:string}>('select product_id from shop_gallery_submissions where id=$1 and author_id=$2',[id,c.user.id]);
   if(!hint)throw notFound();
   await q.one('select id from shop_products where id=$1 for update',[hint.product_id]);
   const item=await q.one<Submission>('select * from shop_gallery_submissions where id=$1 and author_id=$2 for update',[id,c.user.id]);
   if(!item)throw notFound();
   if(item.state==='withdrawn'&&item.image===null&&item.gallery_id===null)return {withdrawn:true};
   if(item.gallery_id)await q.query('delete from shop_product_gallery where id=$1',[item.gallery_id]);
   await q.query("update shop_gallery_submissions set state='withdrawn',revision=$2,image=null,gallery_id=null where id=$1",[id,randomUUID()]);
   await q.query('insert into audit_log(actor_id,action,target,data) values($1,$2,$3,$4)',[c.user.id,'shop.buyer_photo_withdraw',id,{}]);
   return {withdrawn:true};
  });
 });
 r.get('/api/admin/shop/photo-submissions',['admin'],async(c:AuthedCtx)=>{
  const after=c.query.get('after');
  const cursor=after?parse(uuid,after):null;
  const items=await db.query<{id:string}>(`select s.id,s.revision,s.product_id as "productId",s.angle,s.width,s.height,s.state,
    s.created_at as "createdAt",p.name,p.brand,p.article from shop_gallery_submissions s join shop_products p on p.id=s.product_id
    where s.state='pending' and ($1::uuid is null or s.id>$1::uuid) order by s.id limit 51`,[cursor]);
  return {items:items.slice(0,50),next:items.length>50?items[49].id:null};
 });
 r.get('/api/admin/shop/photo-submissions/:id/image',['admin'],async(c:AuthedCtx)=>{
  const id=parse(uuid,c.params.id);
  const item=await db.one<{image:Buffer}>("select image from shop_gallery_submissions where id=$1 and state='pending' and image is not null",[id]);
  if(!item)throw notFound();
  return new Raw('image/png',item.image,{'cache-control':'no-store','x-content-type-options':'nosniff'});
 });
 r.put('/api/admin/shop/photo-submissions/:id',['admin'],async(c:AuthedCtx)=>{
  const id=parse(uuid,c.params.id),b=parse(decision,c.body);
  if(b.decision==='accepted'&&(!b.identityConfirmed||!b.rightsConfirmed||!b.privacyConfirmed))throw bad('photo_review_required','Подтвердите идентичность, права и отсутствие персональных данных');
  return db.tx(async q=>{
   const hint=await q.one<{product_id:string}>('select product_id from shop_gallery_submissions where id=$1',[id]);
   if(!hint)throw notFound();
   const p=await q.one<Product>(`select id,name,brand,article,${productIdentity} as identity from shop_products where id=$1 for update`,[hint.product_id]);
   const s=await q.one<Submission>('select * from shop_gallery_submissions where id=$1 for update',[id]);
   if(!p||!s)throw notFound();
   if(s.state!=='pending'||s.revision!==b.expectedRevision)throw conflict('photo_submission_changed','Снимок уже проверен или отозван');
   let galleryId:string|null=null;
   if(b.decision==='accepted'){
    if(!s.image||JSON.stringify(p.identity)!==JSON.stringify(s.identity))throw conflict('photo_product_changed','Идентичность товара изменилась');
    if(await q.one('select id from shop_product_gallery where product_id=$1 and digest=$2',[p.id,s.digest]))throw conflict('duplicate_gallery_image','Снимок уже есть в галерее');
    const count=await q.one<{n:number}>('select count(*)::int as n from shop_product_gallery where product_id=$1',[p.id]);
    if((count?.n??0)>=12)throw bad('gallery_limit','В галерее уже 12 фото');
    galleryId=randomUUID();
    await q.query(`insert into shop_product_gallery(id,product_id,revision,angle,image,width,height,digest,source_note,rights_note,state,reviewed_at)
      values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,'published',now())`,
      [galleryId,p.id,randomUUID(),s.angle,s.image,s.width,s.height,s.digest,'Фотография покупателя, проверена модератором','Добровольное согласие buyer-photo-v1']);
   }
   const item=await q.one(`update shop_gallery_submissions set state=$2,revision=$3,gallery_id=$4,image=null,reviewed_at=now() where id=$1 returning ${safeCols}`,[id,b.decision,randomUUID(),galleryId]);
   await q.query('insert into audit_log(actor_id,action,target,data) values($1,$2,$3,$4)',[c.user.id,'shop.buyer_photo_review',id,{decision:b.decision,reason:b.reason}]);
   return {item,rewardEnabled:false};
  });
 });
}
