import {randomUUID} from 'node:crypto';
import {z} from 'zod';
import type {Db,Queryable} from '../db/index.ts';
import {bad,conflict,forbidden,notFound,parse,type Router,type AuthedCtx} from '../http/router.ts';
import {config} from '../config.ts';

const field=(max:number)=>z.string().trim().max(max).refine(v=>!/[\u0000-\u001f\u007f]/.test(v));
export const trailerFields=z.object({brand:field(80).refine(v=>v.length>0),model:field(80),year:z.number().int().min(1960).max(2100).nullable(),plate:field(15)}).strict();
const editSchema=trailerFields.extend({revision:z.number().int().min(1).max(2147483646)}).strict();
type Trailer={id:string,brand:string,model:string,year:number|null,plate:string,archived_at:Date|null,revision:number};
export async function listTrailers(q:Queryable,id:string,includeArchived=false){
 return q.query<Trailer>(`select t.id,t.brand,t.model,t.year,t.plate,t.archived_at,t.revision from garage_trailers t
 join users u on u.id::text=t.owner_id where t.owner_id=$1 and u.status='active' and u.deleted_at is null
 and u.owner_id is null and 'client'=any(u.roles) and not ('driver'=any(u.roles))
 and ($2::boolean or t.archived_at is null) order by t.archived_at nulls first,t.created_at,t.id limit 501`,[id,includeArchived]);
}
export async function accessibleTrailer(q:Queryable,id:string,trailerId:string,includeArchived=false){
 return !!await q.one(`select t.id from garage_trailers t join users u on u.id::text=t.owner_id
 where t.id=$2 and t.owner_id=$1 and u.status='active' and u.deleted_at is null
 and u.owner_id is null and 'client'=any(u.roles) and not ('driver'=any(u.roles))
 and ($3::boolean or t.archived_at is null)`,[id,trailerId,includeArchived]);
}
async function owner(q:Queryable,id:string){
 if(config.sandboxInstance)throw forbidden('Trailer changes disabled in sandbox');
 const u=await q.one(`select id from users where id::text=$1 and status='active' and deleted_at is null
 and owner_id is null and 'client'=any(roles) and not ('driver'=any(roles)) for update`,[id]);
 if(!u)throw forbidden('Прицепы добавляет владелец');
}
export function registerTrailers(r:Router,db:Db){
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
   return saved;
  });
 });
}
