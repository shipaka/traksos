import type {Db} from '../db/index.ts';
import type {AuthUser} from '../http/router.ts';
import {bad,forbidden,notFound} from '../http/router.ts';
import {insuranceGroupProgress,type InsuranceGroupOutcome} from '../domain/insuranceGroupProgress.ts';

type Row={
  vehicle_id:string; owned_id:string|null; linked_id:string|null; request_id:string|null;
  status:string|null; insurance_stage:string|null;
};
const uuid=(v:unknown):v is string=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);

/** Internal read only. Every row and the live owner ACL share one PostgreSQL
 * statement snapshot. A retry candidate is not permission to submit: the
 * write service must repeat ACL, consent and uniqueness checks in its tx.
 * No external calls, personal details, policy validity or payment inference.
 */
export async function readInsuranceGroup(db:Db,user:AuthUser,groupId:string){
  if(db.driver!=='pg'||user.status!=='active'||user.owner_id!==null||
    !user.roles.includes('client')||user.roles.includes('driver'))
    throw forbidden('Групповая заявка доступна владельцу автопарка');
  if(!uuid(groupId))throw bad('invalid_group_id','Некорректная групповая заявка');
  const rows=await db.query<Row>(
    `select s.vehicle_id, v.id as owned_id, i.request_id as linked_id,
            r.id as request_id, r.status, r.insurance_stage
       from insurance_group_drafts g
       join users u on u.id=g.owner_id
       cross join lateral unnest(g.vehicle_ids) with ordinality as s(vehicle_id,pos)
       left join vehicles v on v.id=s.vehicle_id and v.owner_id=u.id
       left join insurance_group_items i on i.group_id=g.id and i.vehicle_id=s.vehicle_id
       left join vehicle_service_requests r on r.id=i.request_id and r.owner_id=u.id
         and r.vehicle_id=v.id and r.kind='insurance'
      where g.id=$1 and g.owner_id=$2 and u.status='active'
        and u.owner_id is null and 'client'=any(u.roles) and not ('driver'=any(u.roles))
        and u.deleted_at is null and u.delete_requested_at is null and u.admin_preview_until is null
      order by s.pos`,[groupId,user.id]);
  if(!rows.length)throw notFound('Групповая заявка недоступна');
  const outcomes:InsuranceGroupOutcome[]=rows.map(r=>{
    const base={ownerId:user.id,vehicleId:r.vehicle_id};
    if(!r.owned_id)return {...base,state:'unknown'};
    if(!r.linked_id)return {...base,state:'not_created',retryable:true};
    if(!r.request_id)return {...base,state:'unknown'};
    return {...base,state:'created',requestId:r.request_id};
  });
  // The draft already passed the explicit creation-size policy. Reading a
  // persisted draft must not change its membership if that policy changes.
  const progress=insuranceGroupProgress({ownerId:user.id,vehicleIds:rows.map(r=>r.vehicle_id),
    outcomes,maxVehicles:rows.length});
  const items=progress.items.map((item,index)=>{
    const row=rows[index];
    if(!row.owned_id)return {position:index+1,state:'unavailable' as const};
    if(item.state==='unknown')return {position:index+1,vehicleId:item.vehicleId,state:'reconcile' as const};
    if(item.state==='not_created')return {position:index+1,...item};
    return {position:index+1,...item,requestStatus:row.status,insuranceStage:row.insurance_stage};
  });
  const unavailable=rows.filter(r=>!r.owned_id).length;
  return {groupId,items,created:progress.created,notCreated:progress.notCreated,
    unavailable,reconcile:progress.unknown-unavailable,
    retryVehicleIds:progress.retryVehicleIds,
    allRequestsCreated:progress.allRequestsCreated};
}
