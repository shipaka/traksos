import {decodeInsuranceGroupCapability} from './insuranceGroupRecoveryView.ts';
import type {GarageVehicle} from './insuranceGroupWorkflowScope.ts';

const uuid=(v:unknown):v is string=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
export type GroupOwnerScope=Readonly<{ownerId:string;sessionKey:string;garage:readonly GarageVehicle[]}>;
export function insuranceGroupOwnerScope(ownerId:unknown,sessionKey:unknown,roles:readonly string[],garage:readonly GarageVehicle[]):GroupOwnerScope|null{
  if(!uuid(ownerId)||typeof sessionKey!=='string'||!sessionKey||!roles.includes('client')||roles.includes('driver')||
    !Array.isArray(garage)||!garage.every(v=>v&&uuid(v.id)&&typeof v.label==='string'&&v.label.trim()&&
      !!v.fields&&typeof v.fields==='object'&&!Array.isArray(v.fields))||
    new Set(garage.map(v=>v.id)).size!==garage.length)return null;
  return {ownerId,sessionKey,garage};
}
export function confirmedGroupCapability(raw:unknown,requested:GroupOwnerScope,current:GroupOwnerScope|null){
  if(!current||requested.ownerId!==current.ownerId||requested.sessionKey!==current.sessionKey)return null;
  return decodeInsuranceGroupCapability(raw);
}
