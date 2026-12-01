import type {Queryable} from '../db/index.ts';
import {forbidden,type AuthUser} from '../http/router.ts';
import {readFleetTechnicalVehicleCohort} from './fleetTechnicalWorkspaceSqlSource.ts';
import {readComponentServicePlanInSnapshot,type ComponentServiceAuthority} from './fleetComponentServiceReport.ts';
import type {ComponentCalendarSource,ComponentCalendarSnapshot} from './componentMaintenanceCalendar.ts';
import type {VehicleComponentPlan} from '../domain/componentMaintenanceCalendar.ts';
const uuid=(v:unknown):v is string=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
export interface ComponentCalendarOrganizationAuthority{
  /** Server-side active organization selection + legal epoch and aggregate
   * access. Never infer organizationId from actor.id or request query. */
  selectedOrganization(q:Queryable,actor:AuthUser):Promise<string|null>;
  verify(q:Queryable,actor:AuthUser,organizationId:string,vehicleIds:readonly string[],asOfMs:number):Promise<boolean>;
}
const owner=(actor:AuthUser)=>actor.status==='active'&&actor.owner_id===null&&actor.roles.length===1&&actor.roles[0]==='client'&&uuid(actor.id);
type Cohort=Awaited<ReturnType<typeof readFleetTechnicalVehicleCohort>>;
export class CanonicalComponentCalendarSource implements ComponentCalendarSource{
  constructor(private readonly authority:ComponentServiceAuthority,private readonly organization:ComponentCalendarOrganizationAuthority,
    private readonly maxReadingAgeMs:number,private readonly maxVehicles:number=100){
    if(!Number.isSafeInteger(maxReadingAgeMs)||maxReadingAgeMs<=0||!Number.isSafeInteger(maxVehicles)||maxVehicles<1||maxVehicles>500)
      throw Error('invalid_component_calendar_limits');
  }
  async readAuthorized(q:Queryable,actor:AuthUser,asOfMs:number):Promise<ComponentCalendarSnapshot|null>{
    if(!owner(actor))throw forbidden();
    const organizationId=await this.organization.selectedOrganization(q,actor);
    if(!uuid(organizationId))return null;
    const cohort=await readFleetTechnicalVehicleCohort(q,actor,{organizationId,audience:'owner'});
    const ids=cohort.items.map(v=>v.vehicleId);
    if(!cohort.complete||ids.length>this.maxVehicles||
      !await this.organization.verify(q,actor,organizationId,ids,asOfMs))return null;
    const plans:VehicleComponentPlan[]=[];
    const snapshot=(coverage:ComponentCalendarSnapshot['coverage'],items:VehicleComponentPlan[]):ComponentCalendarSnapshot=>
      ({organizationId,actorId:actor.id,asOfMs,coverage,plans:items});
    let total=0;
    for(const v of cohort.items){
      const result=await readComponentServicePlanInSnapshot(q,actor,{organizationId,vehicleId:v.vehicleId},
        this.authority,asOfMs,this.maxReadingAgeMs,true);
      // Missing component stream or incomplete verified cycle history is
      // unknown coverage, not an empty list of scheduled maintenance.
      if(result.status!=='available')return snapshot('unavailable',[]);
      const r=result.report;
      if(r.cycleHistoryMode!=='verified_cycles'||r.organizationId!==organizationId||r.vehicleId!==v.vehicleId||r.asOfMs!==asOfMs)
        return snapshot('unavailable',[]);
      total+=r.items.length;
      if(total>50000)return snapshot('unavailable',[]);
      // UUID policies are mandatory for persistent task/reminder identity;
      // do not hash or substitute a new ID from an unverified legacy label.
      if(r.items.some(x=>!uuid(x.componentId)||!uuid(x.installationEventId)||(x.policyRevisionId!==null&&!uuid(x.policyRevisionId))))
        return snapshot('unavailable',[]);
      plans.push({organizationId,vehicleId:v.vehicleId,vehicleLabel:v.label,asOfMs,
        items:r.items.map(x=>({componentId:x.componentId,installationEventId:x.installationEventId,
          policyRevisionId:x.policyRevisionId,label:x.label,dueAtMs:x.dueAtMs,time:x.time,km:x.km,status:x.status}))});
    }
    return snapshot('complete',plans);
  }
  async verifyCurrent(q:Queryable,actor:AuthUser,s:ComponentCalendarSnapshot){
    if(!owner(actor)||s.actorId!==actor.id||s.coverage!=='complete'||!uuid(s.organizationId)||
      await this.organization.selectedOrganization(q,actor)!==s.organizationId)return false;
    const cohort:Cohort=await readFleetTechnicalVehicleCohort(q,actor,{organizationId:s.organizationId,audience:'owner'});
    const ids=cohort.items.map(v=>v.vehicleId),planned=new Set(s.plans.map(v=>v.vehicleId));
    if(!cohort.complete||ids.length>this.maxVehicles||planned.size!==s.plans.length||ids.length!==planned.size||
      ids.some(id=>!planned.has(id)))return false;
    return await this.organization.verify(q,actor,s.organizationId,ids,s.asOfMs)===true;
  }
}
