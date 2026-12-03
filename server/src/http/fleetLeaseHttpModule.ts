import type {Db} from '../db/index.ts';
import {createFleetLeaseCalendarCapability,type LeaseCalendarCapabilityOptions} from '../services/fleetLeaseCalendarCapability.ts';
import {registerFleetLeaseCalendarCapabilityRoutes} from './fleetLeaseCalendarCapabilityRoutes.ts';
import type {Router} from './router.ts';
import {registerFleetLeaseCalendarRoutes} from './fleetLeaseCalendarRoutes.ts';
import {registerFleetLeaseReminderPreferenceRoutes} from './fleetLeaseReminderPreferenceRoutes.ts';
import type {LeaseCalendarAuthority} from '../services/fleetLeaseCalendar.ts';
import {registerFleetLeasePreferenceCapabilityRoutes} from './fleetLeasePreferenceCapabilityRoutes.ts';
import {createFleetLeasePreferenceCapability,type LeasePreferenceCapabilityOptions} from '../services/fleetLeasePreferenceCapability.ts';
import {createFleetLeasePreferenceOwnerAuthority,type LeasePreferenceOrganizationBoundary,
  type LeasePreferenceOwnerPolicy} from '../services/fleetLeasePreferenceOwnerAuthority.ts';
import {createFleetLeaseCalendarBudget,createFleetLeasePreferenceBudget,
  type LeasePreferenceBudgetPolicy} from '../services/fleetLeaseCalendarBudget.ts';
import {createFleetLeasePreferenceIntent,type LeasePreferenceIntentOptions} from '../services/fleetLeasePreferenceIntent.ts';

export type FleetLeaseHttpOptions={
  enabled?:boolean;
  allowProduction?:()=>boolean;
  calendar?:{allow:()=>boolean;authority:LeaseCalendarAuthority};
  preferences?:{allow:()=>boolean;boundary:LeasePreferenceOrganizationBoundary;policy:LeasePreferenceOwnerPolicy};
  budget?:LeasePreferenceBudgetPolicy;
  intent?:Omit<LeasePreferenceIntentOptions,'allow'>;
  capability?:Omit<LeasePreferenceCapabilityOptions,'allow'>;
  calendarCapability?:Omit<LeaseCalendarCapabilityOptions,'allow'>;
};
const calendarPath='/api/fleet/lease-calendar',preferencesPath='/api/fleet/lease-reminder-preferences',
  capabilityPath='/api/fleet/lease-reminder-capability';
const gate=(check:()=>boolean)=>{try{return check()===true;}catch{return false;}};

/** Startup-only composition. Not called by the shared app.
 * A single host must own the complete namespace and inject independently
 * approved canonical authorities; a calendar grant is not edit permission.
 * Validate the entire configuration before adding any route. */
export function registerFleetLeaseHttpModule(r:Router,db:Db,o:FleetLeaseHttpOptions={}){
  if(o.enabled!==true)return;
  const production=o.allowProduction,calendar=o.calendar,prefs=o.preferences,budget=o.budget,intent=o.intent,cap=o.capability;
  if(db.driver!=='pg'||typeof production!=='function'||
    typeof calendar?.allow!=='function'||typeof calendar.authority?.read!=='function'||
    typeof calendar.authority?.stillCurrent!=='function'||
    typeof prefs?.allow!=='function'||!prefs.boundary||!prefs.policy||!budget||!intent||!cap||
    !Buffer.isBuffer(budget.key)||!Buffer.isBuffer(intent.key)||!Buffer.isBuffer(cap.key)||
    budget.key.equals(intent.key)||budget.key.equals(cap.key)||intent.key.equals(cap.key)||
    intent.deploymentId!==cap.deploymentId)
    throw Error('Fleet lease HTTP module configuration unavailable');
  // Keep the same aggregate policy snapshot for both adapters.
  const budgetPolicy={...budget,key:Buffer.from(budget.key)};
  const calendarBudget=createFleetLeaseCalendarBudget(db,budgetPolicy);
  const preferenceBudget=createFleetLeasePreferenceBudget(db,budgetPolicy);
  const calendarGate=calendar.allow,preferenceGate=prefs.allow;
  const allowCalendar=()=>gate(production)&&gate(calendarGate);
  const allowPreferences=()=>gate(production)&&gate(preferenceGate);
  const calendarAuthority=calendar.authority;
  // One owner authority instance for discovery, intent and read/write fences.
  const preferenceAuthority=createFleetLeasePreferenceOwnerAuthority(prefs.boundary,prefs.policy);
  const intents=createFleetLeasePreferenceIntent(db,preferenceAuthority,{...intent,allow:allowPreferences});
  const capability=createFleetLeasePreferenceCapability(db,preferenceAuthority,{...cap,allow:allowPreferences});
  const cc=o.calendarCapability;
  if(cc&&(!Buffer.isBuffer(cc.key)||[budget.key,intent.key,cap.key].some(k=>k.equals(cc.key))||cc.deploymentId!==cap.deploymentId))
    throw Error('Fleet lease calendar capability configuration unavailable');
  const calendarCapability=cc?createFleetLeaseCalendarCapability(db,calendarAuthority,{...cc,allow:allowCalendar}):undefined;
  if(calendarCapability&&r.match('GET','/api/fleet/lease-calendar-capability'))throw Error('Fleet lease HTTP route collision');
  // Router.match finds an earlier exact or parameterized match. No shadowing.
  // Host must also prevent subsequent competing route registrations.
  for(const [method,path] of [['GET',calendarPath],['GET',preferencesPath],['POST',preferencesPath],['GET',capabilityPath]] as const){
    if(r.match(method,path))throw Error('Fleet lease HTTP route collision');
  }
  registerFleetLeaseCalendarRoutes(r,db,{enabled:true,allowProductionRead:allowCalendar,
    authority:calendarAuthority,budget:calendarBudget,capability:calendarCapability,includeVehicleLabels:!!calendarCapability});
  if(calendarCapability)registerFleetLeaseCalendarCapabilityRoutes(r,db,{capability:calendarCapability,
    allow:allowCalendar,budget:calendarBudget});
  registerFleetLeaseReminderPreferenceRoutes(r,db,{enabled:true,allowProduction:allowPreferences,
    authority:preferenceAuthority,budget:preferenceBudget,intents,capability});
  registerFleetLeasePreferenceCapabilityRoutes(r,db,{enabled:true,allowProduction:allowPreferences,
    capability,budget:preferenceBudget});
}
