import {buildFleetCostSelection,fleetCostSelectionScope,type FleetCostSelection,type FleetCostVehicleOption} from './fleetCostSelection.ts';
export function costWorkflowScope(sessionKey:string,ownerId:string,garage:readonly FleetCostVehicleOption[]){
  return JSON.stringify([ownerId,fleetCostSelectionScope(sessionKey,garage)]);
}
export function costWorkflowRequest(request:FleetCostSelection,garage:readonly FleetCostVehicleOption[]){
  return buildFleetCostSelection(request.vehicleIds,garage.map(v=>v.id),request.periods);
}
export function sameCostWorkflowRequest(a:FleetCostSelection,b:FleetCostSelection){
  return a.vehicleIds.length===b.vehicleIds.length&&a.vehicleIds.every((id,i)=>id===b.vehicleIds[i])&&
    a.periods.every((p,i)=>p.from===b.periods[i].from&&p.toExclusive===b.periods[i].toExclusive);
}
export function isOrderLedgerEnvelope(raw:unknown):boolean{
  if(!raw||typeof raw!=='object'||Array.isArray(raw))return false;
  const r=raw as Record<string,unknown>;
  return r.source==='order_ledger'&&r.bankVerified===false;
}
