// Restricted operational history; not a repair act, invoice or maintenance log.
// Only rows since the CURRENT explicit grant, for the current vehicle owner.
import type {Db,Queryable} from '../db/index.ts';
import {bad,forbidden} from '../http/router.ts';
import {withMechanicVehicleAccess} from './fleetOrganizationVehicleScope.ts';

type HistoryRow={id:string;source:'order'|'inspection';number:number|null;service:string;status:string;result:string|null;createdAt:string};
type Result={cursorValid:boolean;items:HistoryRow[]};
const cursorPattern=/^(order|inspection):[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
// Parameters are always vehicle, current legacy owner and exact live grant.
// No actor supplied owner or grant; callers must hold withMechanicVehicleAccess.
export const fleetMechanicHistoryCte=`
      with grant_start as (
        select granted_at from fleet_organization_vehicle_scopes where id=$3
      ), records as (
        select o.id,'order'::text as source,o.number,
          case when o.service in ('electric','diag','air','autonomy','tyre','tow','consult') then o.service else 'other' end as service,
          o.status,case when o.result in ('solved','cause_found','not_found') then o.result else null end as result,o.created_at
        from orders o cross join grant_start g
        where o.vehicle_id=$1 and o.client_id=$2 and o.created_at>=g.granted_at
        union all
        select v.id,'inspection'::text,null::int,'inspection',v.status,null::text,v.created_at
        from vehicle_service_requests v cross join grant_start g
        where v.vehicle_id=$1 and v.owner_id=$2 and v.kind='inspection' and v.created_at>=g.granted_at
      )
`;
export async function assertFleetMechanicPilotOwner(q:Queryable,ownerId:string){
  if(!await q.one(`select o.created_by from fleet_organizations o
    join fleet_organization_memberships m on m.organization_id=o.id and m.user_id=$1
      and m.member_role='owner' and m.ended_at is null
    where o.created_by=$1 group by o.created_by having count(*)=1`,[ownerId]))throw forbidden();
}
export async function readFleetMechanicHistory(db:Db,actor:string,org:string,vehicle:string,after:string|null){
  if(after!==null&&!cursorPattern.test(after))throw bad('invalid_cursor');
  const source=after?.split(':')[0]??null,id=after?.split(':')[1]??null;
  const limit=50;
  return db.tx(q=>withMechanicVehicleAccess(q,actor,org,vehicle,async(tx,access)=>{
    // The existing vehicle, membership and grant remain locked throughout.
    // Recheck the pilot's single-organization boundary under the owner lock.
    await assertFleetMechanicPilotOwner(tx,access.legacyOwnerId);
    const result=await tx.one<Result>(`
      ${fleetMechanicHistoryCte}, cursor_row as (
        select created_at,source,id from records where source=$4 and id=$5::uuid
      ), page as (
        select r.* from records r where $4::text is null or exists(
          select 1 from cursor_row c where (r.created_at,r.source,r.id)<(c.created_at,c.source,c.id)
        ) order by created_at desc,source desc,id desc limit $6
      )
      select ($4::text is null or exists(select 1 from cursor_row)) as "cursorValid",
        coalesce((select jsonb_agg(jsonb_build_object('id',p.id,'source',p.source,'number',p.number,
          'service',p.service,'status',p.status,'result',p.result,'createdAt',p.created_at)
          order by p.created_at desc,p.source desc,p.id desc) from page p),'[]'::jsonb) as items
    `,[vehicle,access.legacyOwnerId,access.vehicleScopeId,source,id,limit+1]);
    if(!result?.cursorValid)throw bad('invalid_cursor');
    const items=result.items.slice(0,limit),last=items[items.length-1];
    return {scopeId:access.vehicleScopeId,items,nextCursor:result.items.length>limit?last.source+':'+last.id:null};
  }));
}
