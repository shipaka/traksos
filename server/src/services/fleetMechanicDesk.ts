import type { Db } from '../db/index.ts';
import { bad, forbidden, HttpError, type AuthUser } from '../http/router.ts';
import { ids } from './fleetOrganizationInvitations.ts';
import { readFleetMechanicCabinet } from './fleetOrganizationCabinet.ts';
import type { FleetOrganizationDefectRead } from './fleetOrganizationDefectRead.ts';

function session(actor:AuthUser,organizationId:string){
  ids(actor.id,organizationId);
  if(actor.status!=='active'||actor.owner_id||actor.roles.length!==1||
    !['client','driver'].includes(actor.roles[0]))throw forbidden();
}
const blockedSources = {
  repairs:{state:'not_enabled' as const},
  maintenance:{state:'not_enabled' as const},
  tasks:{state:'not_enabled' as const},
};

// Staged desk. No fallback to legacy owner endpoints, no money/driver data,
// no inferred readiness or conversion of an observation into a repair task.
export class FleetMechanicDesk {
  constructor(private readonly db:Db,private readonly defects:FleetOrganizationDefectRead){}
  async vehicles(actor:AuthUser,organizationId:string,after:string|null=null,limit=20){
    session(actor,organizationId);
    if(!Number.isSafeInteger(limit)||limit<1||limit>50)throw bad('invalid_limit');
    return this.db.tx(q=>readFleetMechanicCabinet(q,actor.id,organizationId,limit,after));
  }
  async overview(actor:AuthUser,organizationId:string,vehicleId:string){
    session(actor,organizationId); ids(vehicleId);
    try{
      const data=await this.defects.recent({actor,organizationId,vehicleId});
      return {defects:{state:'available' as const,...data},...blockedSources};
    }catch(error){
      if(error instanceof HttpError&&[403,404,409].includes(error.status))
        return {defects:{state:'unavailable' as const},...blockedSources};
      throw error;
    }
  }
  async sheets(actor:AuthUser,organizationId:string,vehicleId:string,after?:string){
    session(actor,organizationId);ids(vehicleId);
    return this.defects.list({actor,organizationId,vehicleId},after);
  }
  async history(actor:AuthUser,organizationId:string,vehicleId:string,sheetId:string,before?:number){
    session(actor,organizationId);ids(vehicleId,sheetId);
    return this.defects.history({actor,organizationId,vehicleId},sheetId,before);
  }
}
