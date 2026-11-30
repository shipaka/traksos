import {insuranceGroupProgressView} from './insuranceGroupProgressView.ts';
import type {DraftReply,GarageChoice} from './insuranceGroupDraftActions.ts';

type GarageVehicle=GarageChoice&{fields:Record<string,unknown>};
export function scopedInsuranceProgress(draft:DraftReply,raw:unknown){
  const view=insuranceGroupProgressView(draft.id,raw);
  if(!view||view.total!==draft.vehicleIds.length)return null;
  // Unavailable entries deliberately do not contain IDs; all visible ones
  // must match the exact ordered membership of the acknowledged draft.
  if(view.items.some((row,i)=>row.state!=='unavailable'&&row.vehicleId!==draft.vehicleIds[i]))return null;
  return view;
}
export function canPrepareGroupVehicle(draft:DraftReply,raw:unknown,garage:readonly GarageVehicle[],vehicleId:string){
  const view=scopedInsuranceProgress(draft,raw);
  return !!view&&garage.filter(v=>v.id===vehicleId).length===1&&
    view.items.some(row=>row.vehicleId===vehicleId&&row.canPrepare);
}
export type {GarageVehicle};
