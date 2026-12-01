import type { Db } from '../db/index.ts';
import { bad, forbidden, HttpError, type AuthUser } from '../http/router.ts';
import { ids } from './fleetOrganizationInvitations.ts';
import { readFleetMechanicCabinet } from './fleetOrganizationCabinet.ts';
import type { FleetOrganizationDefectRead } from './fleetOrganizationDefectRead.ts';

import type {FleetTechnicalTasks,TaskTimeZoneSource} from './fleetTechnicalTasks.ts';

import type {FleetMechanicServiceRead} from './fleetMechanicServiceRead.ts';

function session(actor:AuthUser,organizationId:string){
  ids(actor.id,organizationId);
  if(actor.status!=='active'||actor.owner_id||actor.roles.length!==1||
    !['client','driver'].includes(actor.roles[0]))throw forbidden();
}
const blockedSources = {
  repairs:{state:'not_enabled' as const},
  maintenance:{state:'not_enabled' as const},

};

// Staged desk. No fallback to legacy owner endpoints, no money/driver data,
// no inferred readiness or conversion of an observation into a repair task.
export class FleetMechanicDesk {
  constructor(private readonly db:Db,private readonly defects:FleetOrganizationDefectRead,
    private readonly taskSource?:{service:FleetTechnicalTasks;timeZone:TaskTimeZoneSource},
    private readonly serviceSource?:FleetMechanicServiceRead){}
  async vehicles(actor:AuthUser,organizationId:string,after:string|null=null,limit=20){
    session(actor,organizationId);
    if(!Number.isSafeInteger(limit)||limit<1||limit>50)throw bad('invalid_limit');
    return this.db.tx(q=>readFleetMechanicCabinet(q,actor.id,organizationId,limit,after));
  }
  async overview(actor:AuthUser,organizationId:string,vehicleId:string){
    session(actor,organizationId); ids(vehicleId);
    const tasks=await this.taskOverview(actor,organizationId,vehicleId);
    const maintenance=this.serviceSource?{state:'separate_read' as const}:blockedSources.maintenance;
    const repairs=this.serviceSource?{state:'separate_read' as const}:blockedSources.repairs;
    try{
      const data=await this.defects.recent({actor,organizationId,vehicleId});
      return {defects:{state:'available' as const,...data},maintenance,repairs,tasks};
    }catch(error){
      if(error instanceof HttpError&&[403,404,409].includes(error.status))
        return {defects:{state:'unavailable' as const},maintenance,repairs,tasks};
      throw error;
    }
  }
  private async taskOverview(actor:AuthUser,org:string,vehicle:string){
    if(!this.taskSource)return {state:'not_enabled' as const};
    try{
      const data=await this.taskSource.service.mechanicPage(actor,org,vehicle,{filter:'active'},this.taskSource.timeZone);
      return {state:'available' as const,...data};
    }catch(error){
      if(error instanceof HttpError&&[403,404,409].includes(error.status))return {state:'unavailable' as const};
      if(error instanceof HttpError&&error.code==='calendar_unavailable')return {state:'calendar_unavailable' as const};
      throw error;
    }
  }
  async maintenance(actor:AuthUser,org:string,vehicle:string){
    session(actor,org);ids(vehicle);
    if(!this.serviceSource)throw forbidden('Раздел ТО пока не подключён');
    return this.serviceSource.maintenance(actor,org,vehicle);
  }
  async repairs(actor:AuthUser,org:string,vehicle:string,filter:'all'|'active'){
    session(actor,org);ids(vehicle);
    if(!this.serviceSource)throw forbidden('Раздел ремонтов пока не подключён');
    return this.serviceSource.repairs(actor,org,vehicle,filter);
  }
  async tasks(actor:AuthUser,org:string,vehicle:string,input:{after?:string;filter?:string;day?:string}){
    session(actor,org);ids(vehicle);
    if(!this.taskSource)throw forbidden('Раздел задач пока не подключён');
    return this.taskSource.service.mechanicPage(actor,org,vehicle,input,this.taskSource.timeZone);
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
