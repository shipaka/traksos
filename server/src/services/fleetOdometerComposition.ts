import type {Db} from '../db/index.ts';
import type {FleetOdometerOptions} from '../http/fleetOdometerRoutes.ts';
import {createFleetOdometerBudget,type OdometerBudgetPolicy} from './fleetOdometerRequestBudget.ts';
import {validateFleetOdometerPhoto} from './fleetOdometerPhotoValidator.ts';

// Explicit host composition, never from request data or environment alone.
// Keep disabled until policy approval, deployment resource limits, privacy
// retention and real database/browser/device acceptance are satisfied.
export function stagedFleetOdometerOptions(db:Db,policy:OdometerBudgetPolicy,
  approvedForIsolatedAcceptance:boolean):FleetOdometerOptions{
  if(approvedForIsolatedAcceptance!==true)return {enabled:false};
  return {enabled:true,budget:createFleetOdometerBudget(db,policy),validatePhoto:validateFleetOdometerPhoto};
}
