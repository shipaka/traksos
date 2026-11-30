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
  return !!raw&&typeof raw==='object'&&!Array.isArray(raw)&&
    Object.keys(raw).length===1&&(raw as Record<string,unknown>).enabled===true;
}
