import type {Queryable} from '../db/index.ts';
import type {AuthUser} from '../http/router.ts';
import {forbidden} from '../http/router.ts';
import type {ComponentScope,ComponentEvent} from '../domain/fleetComponentLifecycle.ts';
import type {ComponentServiceRegistryAuthority,ServiceMount} from './componentServiceRegistry.ts';
import type {ComponentCalendarOrganizationAuthority} from './canonicalComponentCalendarSource.ts';
import {FleetTechnicalOrganizationAccess,type TechnicalVehicleGrant} from './fleetTechnicalOrganizationAccess.ts';
type PolicySettings=Parameters<ComponentServiceRegistryAuthority['policy']>[3];
type Confirmation=Awaited<ReturnType<ComponentServiceRegistryAuthority['confirm']>>;
export interface TechnicalRegistryProofSource{
  /** Must verify full historical permission and inventory for ALL stream
   * events AND service revision rows, with exact legal/ownership epoch.
   * Unknown or partial history is not a complete empty inventory. */
  inventory(q:Queryable,actor:AuthUser,g:TechnicalVehicleGrant,events:readonly ComponentEvent[],asOfMs:number):Promise<boolean>;
  policy(q:Queryable,actor:AuthUser,g:TechnicalVehicleGrant,mount:ServiceMount,settings:PolicySettings,sourceRef:string):Promise<boolean>;
  confirm(q:Queryable,actor:AuthUser,g:TechnicalVehicleGrant,mount:ServiceMount,previousRevisionId:string,
    repairKind:'internal_repair'|'external_repair',repairId:string,now:number):Promise<Confirmation>;
  odometer(q:Queryable,actor:AuthUser,g:TechnicalVehicleGrant,events:readonly ComponentEvent[],asOfMs:number):
    ReturnType<ComponentServiceRegistryAuthority['odometer']>;
}
export class OrganizationComponentRegistryAuthority implements ComponentServiceRegistryAuthority{
  constructor(private readonly access:FleetTechnicalOrganizationAccess,private readonly proof:TechnicalRegistryProofSource){}
  async authorize(q:Queryable,actor:AuthUser,s:ComponentScope,mode:'read'|'write'){
    if(mode==='write')await this.access.requireOwnerWrite(q,actor,s);
    else await this.access.require(q,actor,s,'owner');
  }
  async inventory(q:Queryable,actor:AuthUser,s:ComponentScope,events:readonly ComponentEvent[],asOfMs:number){
    const g=await this.access.require(q,actor,s,'owner');
    return await this.proof.inventory(q,actor,g,events,asOfMs)===true;
  }
  async policy(q:Queryable,actor:AuthUser,mount:ServiceMount,settings:PolicySettings,sourceRef:string){
    const g=await this.access.require(q,actor,mount,'owner');
    if(await this.proof.policy(q,actor,g,mount,settings,sourceRef)!==true)throw forbidden();
  }
  async confirm(q:Queryable,actor:AuthUser,mount:ServiceMount,previousRevisionId:string,repairKind:'internal_repair'|'external_repair',repairId:string,now:number){
    const g=await this.access.require(q,actor,mount,'owner');
    return this.proof.confirm(q,actor,g,mount,previousRevisionId,repairKind,repairId,now);
  }
  async odometer(q:Queryable,actor:AuthUser,s:ComponentScope,events:readonly ComponentEvent[],asOfMs:number){
    const g=await this.access.require(q,actor,s,'owner');
    return this.proof.odometer(q,actor,g,events,asOfMs);
  }
}
export class OrganizationComponentCalendarAuthority implements ComponentCalendarOrganizationAuthority{
  constructor(private readonly access:FleetTechnicalOrganizationAccess){}
  selectedOrganization(q:Queryable,actor:AuthUser){return this.access.selectedOwnerOrganization(q,actor);}
  async verify(q:Queryable,actor:AuthUser,organizationId:string,vehicleIds:readonly string[],_asOfMs:number){
    if(!await this.access.verifyOwnerOrganization(q,actor,organizationId)||new Set(vehicleIds).size!==vehicleIds.length)return false;
    for(const vehicleId of vehicleIds)await this.access.require(q,actor,{organizationId,vehicleId},'owner');
    return true;
  }
}
