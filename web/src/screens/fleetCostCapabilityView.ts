import {costWorkflowScope} from './fleetCostWorkflowScope.ts';
import type {FleetCostVehicleOption} from './fleetCostSelection.ts';
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
export const FLEET_COST_CAPABILITY_PATH='/api/fleet/cost-comparison/capability';
export function fleetCostCapabilityScope(sessionKey:string,ownerId:string,garage:readonly FleetCostVehicleOption[]):string|null{
  if(!sessionKey||!uuid.test(ownerId)||garage.length===0||
    garage.some(v=>!uuid.test(v.id))||new Set(garage.map(v=>v.id)).size!==garage.length)return null;
  return costWorkflowScope(sessionKey,ownerId,garage);
}
export function fleetCostCapabilityEnabled(raw:unknown):boolean{
  if(!raw||typeof raw!=='object'||Array.isArray(raw))return false;
  const r=raw as Record<string,unknown>;
  return r.enabled===true&&(Object.keys(r).length===1||
    (Object.keys(r).length===2&&r.repairMileage===true));
}

export function fleetCostMileageEnabled(raw:unknown):boolean{
  return fleetCostCapabilityEnabled(raw)&&(raw as Record<string,unknown>).repairMileage===true;
}
