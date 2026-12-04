// One read-only snapshot for an explicitly assigned vehicle. Counts are
// operational, not a maintenance completion, repair cost or safety decision.
import type {Db} from '../db/index.ts';
import {forbidden} from '../http/router.ts';
import {withMechanicVehicleAccess} from './fleetOrganizationVehicleScope.ts';
import {assertFleetMechanicPilotOwner,fleetMechanicHistoryCte} from './fleetMechanicHistory.ts';
type Overview={
  tasks:{assigned:number;inProgress:number;awaitingOwner:number;accepted:number;cancelled:number;nextDueOn:string|null};
  history:{orders:number;inspections:number;latestAt:string|null};
};
export async function readFleetMechanicVehicleOverview(db:Db,actor:string,org:string,vehicle:string){
  if(db.driver!=='pg')throw forbidden();
  return db.tx(q=>withMechanicVehicleAccess(q,actor,org,vehicle,async(tx,a)=>{
    await assertFleetMechanicPilotOwner(tx,a.legacyOwnerId);
    const summary=await tx.one<Overview>(`
      ${fleetMechanicHistoryCte},
      task_counts as (
        select count(*) filter(where state='assigned')::int as assigned,
          count(*) filter(where state='in_progress')::int as in_progress,
          count(*) filter(where state='reported_done')::int as awaiting_owner,
          count(*) filter(where state='accepted')::int as accepted,
          count(*) filter(where state='cancelled')::int as cancelled,
          min(due_on) filter(where state in ('assigned','in_progress','reported_done'))::text as next_due
        from fleet_mechanic_tasks where vehicle_scope_id=$3
      ), history_counts as (
        select count(*) filter(where source='order')::int as orders,
          count(*) filter(where source='inspection')::int as inspections,max(created_at) as latest_at from records
      )
      select jsonb_build_object('assigned',t.assigned,'inProgress',t.in_progress,'awaitingOwner',t.awaiting_owner,
        'accepted',t.accepted,'cancelled',t.cancelled,'nextDueOn',t.next_due) as tasks,
        jsonb_build_object('orders',h.orders,'inspections',h.inspections,'latestAt',h.latest_at) as history
      from task_counts t cross join history_counts h
    `,[vehicle,a.legacyOwnerId,a.vehicleScopeId]);
    if(!summary)throw Error('Missing overview');
    return {scopeId:a.vehicleScopeId,...summary};
  }));
}
