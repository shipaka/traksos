import type {Queryable} from '../db/index.ts';
import {notFound,type AuthUser} from '../http/router.ts';

export type MiniTimelineEntry={id:string,kind:'diagnostic'|'received'|'coupled'|'uncoupled'|'repair'|'parts'|'booking',at:string|Date,title:string,subtitle:string|null};
type VehicleScope='truck'|'trailer';

// Return short allowlisted metadata; never return coordinates, full report, account ID,
// private notes or a different user's report. Full details stay in the Mini cabinet.
export async function diagnosticTimeline(q:Queryable,user:AuthUser,id:string,scope:VehicleScope):Promise<MiniTimelineEntry[]>{
 const column=scope==='truck'?'garage_vehicle_id':'garage_trailer_id';
 const own=await q.query<MiniTimelineEntry>(`select id::text as id,'diagnostic' as kind,observed_at as at,
 coalesce(nullif(payload->>'blockLabel',''),'Неизвестный блок') as title,
 case when payload->>'kind'='LIVE_READ' then case payload->>'outcome'
   when 'DECODED' then 'Опрос Mini · списки получены'
   when 'PARTIAL' then 'Опрос Mini · неполный результат'
   else 'Опрос Mini · нет подтверждённого списка' end
 else concat_ws(' · ',payload->>'format',payload->>'outcome') end as subtitle
 from mini_private_reports where owner_id=$1 and ${column}=$2
 order by observed_at desc,id desc limit 100`,[user.id,id]);
 if(user.owner_id||user.roles.includes('driver')||!user.roles.includes('client'))return own;
 const assetJoin=scope==='truck'?'join vehicles v on v.id::text=s.vehicle_id and v.owner_id::text=s.recipient_id':'join garage_trailers t on t.id=s.trailer_id and t.owner_id=s.recipient_id and o.garage_trailer_id=t.id';
 const assetColumn=scope==='truck'?'s.vehicle_id':'s.trailer_id';
 const received=await q.query<MiniTimelineEntry>(`select s.id::text as id,'received' as kind,s.shared_at as at,
 coalesce(nullif(s.summary->>'blockLabel',''),'Неизвестный блок') as title,
 concat_ws(' · ',s.summary->>'format',s.summary->>'outcome') as subtitle
 from mini_shared_reports s join orders o on o.id::text=s.order_id and o.client_id::text=s.recipient_id
 ${assetJoin}
 where s.recipient_id=$1 and ${assetColumn}=$2 order by s.shared_at desc,s.id desc limit 100`,[user.id,id]);
 return sortTimeline([...own,...received]).slice(0,100);
}
export function sortTimeline<T extends {at:string|Date,id:string,kind:string}>(items:T[]):T[]{
 return [...items].sort((a,b)=>new Date(b.at).getTime()-new Date(a.at).getTime()||a.kind.localeCompare(b.kind)||a.id.localeCompare(b.id));
}
// Only the owning account sees past coupling intervals. Current driver gets
// their personal diagnostic metadata, not fleet movements.
export async function trailerTimeline(q:Queryable,user:AuthUser,id:string,authorized:boolean):Promise<MiniTimelineEntry[]>{
 if(!authorized)throw notFound('Прицеп недоступен');
 const rows=await diagnosticTimeline(q,user,id,'trailer');
 const repairs=await q.query<MiniTimelineEntry>(`select id::text as id,'repair' as kind,created_at as at,
 concat('Заявка №',number) as title,concat_ws(' · ',service,status) as subtitle
 from orders where garage_trailer_id=$2 and client_id::text=$1 and ($3::uuid is null or created_by=$3)
 order by created_at desc,id desc limit 100`,[user.owner_id??user.id,id,user.owner_id?user.id:null]);
 rows.push(...repairs);
 const bookings=await q.query<MiniTimelineEntry>(`select b.id::text as id,'booking' as kind,b.created_at as at,concat('СТО · запись №',b.number) as title,concat_ws(' · ',c.name,b.status) as subtitle from service_bookings b join service_centers c on c.id=b.center_id where b.garage_trailer_id=$2 and b.client_id::text=$1 and ($3::uuid is null or b.created_by=$3) order by b.created_at desc,b.id desc limit 100`,[user.owner_id??user.id,id,user.owner_id?user.id:null]);
 rows.push(...bookings);
 if(user.owner_id||user.roles.includes('driver')||!user.roles.includes('client'))return sortTimeline(rows).slice(0,100);
 const purchases=await q.query<MiniTimelineEntry>(`select id::text as id,'parts' as kind,created_at as at,concat('Запчасти · заказ №',number) as title,status as subtitle from shop_orders where client_id::text=$1 and garage_trailer_id=$2 order by created_at desc,id desc limit 100`,[user.id,id]);
 rows.push(...purchases);
 const couplings=await q.query<{id:string,started_at:string|Date,ended_at:string|Date|null,label:string|null}>(`
 select g.id,g.started_at,g.ended_at,case when v.id is not null then concat_ws(' · ',v.brand,v.model,v.plate) end as label
 from garage_couplings g left join vehicles v on v.id=g.truck_id and v.owner_id::text=g.owner_id
 where g.owner_id=$1 and g.trailer_id=$2 order by g.started_at desc,g.id desc limit 100`,[user.id,id]);
 for(const g of couplings){
  rows.push({id:g.id,kind:'coupled',at:g.started_at,title:'Сформирована сцепка',subtitle:g.label});
  if(g.ended_at)rows.push({id:g.id,kind:'uncoupled',at:g.ended_at,title:'Сцепка завершена',subtitle:g.label});
 }
 return sortTimeline(rows).slice(0,100);
}
