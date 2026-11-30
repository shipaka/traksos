import {insuranceGroupProgressView} from './insuranceGroupProgressView.ts';
import type {RecoveryGroup} from './insuranceGroupRecoveryView.ts';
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

/** A recovered group has no client-side acknowledgement of its membership.
 * Only the canonical progress read can establish it. Redacted positions
 * remain read-only; never fill them from garage order or a guessed ID.
 */
export function recoveredGroupScope(group:RecoveryGroup,raw:unknown,garage:readonly GarageVehicle[]){
  const view=insuranceGroupProgressView(group.id,raw);
  if(!view||view.total!==group.vehicleCount)return null;
  if(view.items.some(row=>row.vehicleId&&garage.filter(v=>v.id===row.vehicleId).length!==1))return null;
  if(view.unavailable)return {view,draft:null};
  const ids=view.items.map(row=>row.vehicleId);
  if(ids.some(id=>!id))return null;
  const draft:DraftReply=Object.freeze({id:group.id,createdAt:group.createdAt,state:'draft',replayed:true,
    vehicleIds:Object.freeze(ids as string[])});
  return {view,draft};
}
export function canPrepareRecoveredVehicle(draft:DraftReply,raw:unknown,garage:readonly GarageVehicle[],vehicleId:string){
  const view=scopedInsuranceProgress(draft,raw);
  return !!view&&view.unavailable===0&&draft.vehicleIds.every(id=>garage.filter(v=>v.id===id).length===1)&&
    canPrepareGroupVehicle(draft,raw,garage,vehicleId);
}
