import {randomUUID} from 'node:crypto';
import {z} from 'zod';
import type {Db,Queryable} from '../db/index.ts';
import {bad,conflict,forbidden,notFound,parse,type Router,type AuthedCtx} from '../http/router.ts';
import {config} from '../config.ts';
import {trailerTimeline} from './miniTimeline.ts';

const field=(max:number)=>z.string().trim().max(max).refine(v=>!/[\u0000-\u001f\u007f]/.test(v));
export const trailerFields=z.object({brand:field(80).refine(v=>v.length>0),model:field(80),year:z.number().int().min(1960).max(2100).nullable(),plate:field(15)}).strict();
const editSchema=trailerFields.extend({revision:z.number().int().min(1).max(2147483646)}).strict();
type Trailer={id:string,brand:string,model:string,year:number|null,plate:string,archived_at:Date|null,revision:number,truck_id:string|null,truck_label:string|null};
export const couplingInput=z.object({truckId:z.string().uuid().nullable(),revision:z.number().int().min(1).max(2147483646)}).strict();
// Current driver access follows the active coupling and live assignment, not a copied driver ID.
const scope=`((u.id::text=t.owner_id and u.owner_id is null and 'client'=any(u.roles) and not ('driver'=any(u.roles)))
 or (t.archived_at is null and 'driver'=any(u.roles) and u.owner_id::text=t.owner_id and v.driver_id=u.id))`;
const from=`from garage_trailers t join users u on u.id::text=$1
 left join garage_couplings g on g.trailer_id=t.id and g.owner_id=t.owner_id and g.ended_at is null
 left join vehicles v on v.id=g.truck_id and v.owner_id::text=t.owner_id`;
export async function listTrailers(q:Queryable,id:string,includeArchived=false){
 return q.query<Trailer>(`select t.id,t.brand,t.model,t.year,t.plate,t.archived_at,t.revision,
 v.id as truck_id,case when v.id is not null then concat_ws(' · ',v.brand,v.model,v.plate) end as truck_label
 ${from} where u.status='active' and u.deleted_at is null and ${scope}
 and ($2::boolean or t.archived_at is null) order by t.archived_at nulls first,t.created_at,t.id limit 501`,[id,includeArchived]);
}
export async function accessibleTrailer(q:Queryable,id:string,trailerId:string,includeArchived=false){
 return !!await q.one(`select t.id ${from} where t.id=$2 and u.status='active' and u.deleted_at is null
 and ${scope} and ($3::boolean or t.archived_at is null)`,[id,trailerId,includeArchived]);
}
async function owner(q:Queryable,id:string){
 if(config.sandboxInstance)throw forbidden('Trailer changes disabled in sandbox');
 const u=await q.one(`select id from users where id::text=$1 and status='active' and deleted_at is null
 and owner_id is null and 'client'=any(roles) and not ('driver'=any(roles)) for update`,[id]);
 if(!u)throw forbidden('Прицепы добавляет владелец');
}
export function registerTrailers(r:Router,db:Db){
 r.get('/api/me/mini-trailers/:id/timeline',true,async(c:AuthedCtx)=>{
  const id=parse(z.string().uuid(),c.params.id);
  return {items:await trailerTimeline(db,c.user,id,await accessibleTrailer(db,c.user.id,id,true))};
 });
 r.get('/api/me/mini-trailers/:id/couplings',true,async(c:AuthedCtx)=>{
  const id=parse(z.string().uuid(),c.params.id);
  // Past fleet movements are owner-only. Drivers receive current trailer only.
  const t=await db.one('select id from garage_trailers where owner_id=$1 and id=$2',[c.user.id,id]);
  if(!t||c.user.owner_id||!c.user.roles.includes('client')||c.user.roles.includes('driver'))throw notFound();
  const after=c.query.get('after');
  const cursor=after===null?null:parse(z.string().uuid(),after);
  if(cursor&&!await db.one('select id from garage_couplings where id=$1 and owner_id=$2 and trailer_id=$3',[cursor,c.user.id,id]))
   throw conflict('coupling_history_changed','История изменилась. Перечитайте список с начала.');
  const rows=await db.query<{id:string}>(`select g.id,g.truck_id,g.started_at,g.ended_at,
    case when v.id is not null then concat_ws(' · ',v.brand,v.model,v.plate) end as truck_label
    from garage_couplings g left join vehicles v on v.id=g.truck_id and v.owner_id::text=g.owner_id
    left join garage_couplings point on point.id=$3::uuid and point.owner_id=g.owner_id and point.trailer_id=g.trailer_id
    where g.owner_id=$1 and g.trailer_id=$2
    and ($3::uuid is null or (g.started_at<point.started_at or (g.started_at=point.started_at and g.id>point.id)))
    order by g.started_at desc,g.id asc limit 101`,[c.user.id,id,cursor]);
  const items=rows.slice(0,100);
  return {items,next:rows.length>100?items[items.length-1].id:null};
 });
 r.post('/api/me/mini-trailers/:id/coupling',true,async(c:AuthedCtx)=>{
  const id=parse(z.string().uuid(),c.params.id),b=parse(couplingInput,c.body);
  return db.tx(async(q)=>{
   await owner(q,c.user.id);
   const trailer=await q.one<{revision:number,archived_at:Date|null}>('select revision,archived_at from garage_trailers where owner_id=$1 and id=$2 for update',[c.user.id,id]);
   if(!trailer||trailer.archived_at||trailer.revision!==b.revision)throw conflict('trailer_changed');
   const current=await q.one<{truck_id:string}>('select truck_id from garage_couplings where trailer_id=$1 and ended_at is null for update',[id]);
   if(b.truckId){
    const truck=await q.one('select id from vehicles where id=$1 and owner_id::text=$2 for update',[b.truckId,c.user.id]);
    if(!truck)throw notFound('Тягач недоступен');
    const occupied=await q.one('select id from garage_couplings where truck_id=$1 and trailer_id<>$2 and ended_at is null',[b.truckId,id]);
    if(occupied)throw conflict('truck_already_coupled','Сначала расцепите другой прицеп');
   }
   if((current?.truck_id??null)===b.truckId)return {ok:true,revision:trailer.revision};
   await q.query('update garage_couplings set ended_at=greatest(now(),started_at) where trailer_id=$1 and ended_at is null',[id]);
   if(b.truckId)await q.query('insert into garage_couplings(id,owner_id,trailer_id,truck_id) values($1,$2,$3,$4)',[randomUUID(),c.user.id,id,b.truckId]);
   await q.query('update garage_trailers set revision=revision+1 where id=$1',[id]);
   return {ok:true,revision:trailer.revision+1};
  });
 });
 r.get('/api/me/mini-trailers',true,async(c:AuthedCtx)=>({items:await listTrailers(db,c.user.id,true)}));
 r.post('/api/me/mini-trailers',true,async(c:AuthedCtx)=>{
  const data=parse(trailerFields,c.body);
  return db.tx(async(q)=>{
   await owner(q,c.user.id);
   const count=await q.one<{n:string}>('select count(*) as n from garage_trailers where owner_id=$1',[c.user.id]);
   if(Number(count?.n??0)>=500)throw conflict('trailer_limit');
   return q.one<Trailer>(`insert into garage_trailers(id,owner_id,brand,model,year,plate) values($1,$2,$3,$4,$5,$6)
   returning id,brand,model,year,plate,archived_at,revision`,[randomUUID(),c.user.id,data.brand,data.model,data.year,data.plate.toUpperCase()]);
  });
 });
 r.patch('/api/me/mini-trailers/:id',true,async(c:AuthedCtx)=>{
  const id=parse(z.string().uuid(),c.params.id),data=parse(editSchema,c.body);
  return db.tx(async(q)=>{
   await owner(q,c.user.id);
   const saved=await q.one<Trailer>(`update garage_trailers set brand=$3,model=$4,year=$5,plate=$6,revision=revision+1
   where owner_id=$1 and id=$2 and revision=$7 and archived_at is null returning id,brand,model,year,plate,archived_at,revision`,
   [c.user.id,id,data.brand,data.model,data.year,data.plate.toUpperCase(),data.revision]);
   if(!saved)throw conflict('trailer_changed','Карточка недоступна или изменена');
   return saved;
  });
 });
 r.post('/api/me/mini-trailers/:id/archive',true,async(c:AuthedCtx)=>{
  const id=parse(z.string().uuid(),c.params.id),b=parse(z.object({revision:z.number().int().min(1).max(2147483646),archived:z.boolean()}).strict(),c.body);
  return db.tx(async(q)=>{
   await owner(q,c.user.id);
   const saved=await q.one<Trailer>(`update garage_trailers set archived_at=case when $4 then coalesce(archived_at,now()) else null end,revision=revision+1
   where owner_id=$1 and id=$2 and revision=$3 returning id,brand,model,year,plate,archived_at,revision`,[c.user.id,id,b.revision,b.archived]);
   if(!saved)throw conflict('trailer_changed');
   if(b.archived)await q.query('update garage_couplings set ended_at=greatest(now(),started_at) where trailer_id=$1 and ended_at is null',[id]);
   return saved;
  });
 });
}
