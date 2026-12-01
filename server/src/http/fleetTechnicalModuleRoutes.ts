import type {Router,AuthedCtx} from './router.ts';
import {registerComponentReminderPreferenceRoutes} from './componentReminderPreferenceRoutes.ts';
import type {ComponentReminderPreferenceStore} from '../services/componentReminderPreferenceStore.ts';
import {bad} from './router.ts';
import type {Db} from '../db/index.ts';
import {FleetComponentServiceReport} from '../services/fleetComponentServiceReport.ts';
import type {ComponentServiceRegistry} from '../services/componentServiceRegistry.ts';
import type {ComponentServiceTaskStore} from '../services/componentServiceTaskStore.ts';
import type {FleetTechnicalWorkspaceReport} from '../services/fleetTechnicalWorkspaceReport.ts';
import type {VehicleTechnicalHistoryReport} from '../services/vehicleTechnicalHistoryReport.ts';
import type {FleetComponentReplacementReport} from '../services/fleetComponentReplacementReport.ts';
import {registerComponentServiceTaskRoutes} from './componentServiceTaskRoutes.ts';
import {registerFleetTechnicalWorkspaceRoutes} from './fleetTechnicalWorkspaceRoutes.ts';
import {registerVehicleTechnicalHistoryRoutes} from './vehicleTechnicalHistoryRoutes.ts';
import {registerFleetComponentReplacementRoutes} from './fleetComponentReplacementRoutes.ts';
/** Composition point. Do not mount twice or combine with individual
 * registrars. Deployment owner must verify schema and trusted authority. */
export function registerFleetTechnicalModuleRoutes(router:Router,db:Db,options:{
  enabled:boolean;schemaVerified:boolean;registry?:ComponentServiceRegistry;maxReadingAgeMs?:number;
  reminderPreferences?:ComponentReminderPreferenceStore;
  taskStore?:ComponentServiceTaskStore;workspace?:FleetTechnicalWorkspaceReport;
  history?:VehicleTechnicalHistoryReport;replacements?:FleetComponentReplacementReport;
}){
  if(options.enabled!==true||options.schemaVerified!==true||db.driver!=='pg'||!options.registry||
    typeof options.maxReadingAgeMs!=='number'||!Number.isSafeInteger(options.maxReadingAgeMs)||options.maxReadingAgeMs<=0)return false;
  const registry=options.registry,plan=new FleetComponentServiceReport(db,registry,options.maxReadingAgeMs,Date.now,true);
  const prefix='/api/fleet/organizations/:organizationId/vehicles/:vehicleId';
  router.get(prefix+'/component-service-plan',true,(c:AuthedCtx)=>{
    if(c.query.toString())throw bad('invalid_component_service_query');
    return plan.read(c.user,{organizationId:c.params.organizationId,vehicleId:c.params.vehicleId});
  });
  router.post(prefix+'/components/:componentId/installations/:installationEventId/service-revisions',true,(c:AuthedCtx)=>{
    if(c.query.toString())throw bad('invalid_component_service_query');
    return registry.append(c.user,{organizationId:c.params.organizationId,vehicleId:c.params.vehicleId,
      componentId:c.params.componentId,installationEventId:c.params.installationEventId},c.body);
  });
  if(options.reminderPreferences)registerComponentReminderPreferenceRoutes(router,options.reminderPreferences);
  if(options.taskStore)registerComponentServiceTaskRoutes(router,options.taskStore);
  if(options.workspace)registerFleetTechnicalWorkspaceRoutes(router,options.workspace);
  if(options.history)registerVehicleTechnicalHistoryRoutes(router,options.history);
  if(options.replacements)registerFleetComponentReplacementRoutes(router,options.replacements);
  return true;
}
