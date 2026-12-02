import type {Db} from '../db/index.ts';
import type {Router} from './router.ts';
import {registerFleetLeaseCalendarRoutes} from './fleetLeaseCalendarRoutes.ts';
import {registerFleetLeaseReminderPreferenceRoutes} from './fleetLeaseReminderPreferenceRoutes.ts';
import type {LeaseCalendarAuthority} from '../services/fleetLeaseCalendar.ts';
import type {LeasePreferenceAuthority} from '../services/fleetLeaseReminderPreferences.ts';
import {createFleetLeaseCalendarBudget,createFleetLeasePreferenceBudget,
  type LeasePreferenceBudgetPolicy} from '../services/fleetLeaseCalendarBudget.ts';
import {createFleetLeasePreferenceIntent,type LeasePreferenceIntentOptions} from '../services/fleetLeasePreferenceIntent.ts';

export type FleetLeaseHttpOptions={
  enabled?:boolean;
  allowProduction?:()=>boolean;
  calendar?:{allow:()=>boolean;authority:LeaseCalendarAuthority};
  preferences?:{allow:()=>boolean;authority:LeasePreferenceAuthority};
  budget?:LeasePreferenceBudgetPolicy;
  intent?:Omit<LeasePreferenceIntentOptions,'allow'>;
};
const calendarPath='/api/fleet/lease-calendar',preferencesPath='/api/fleet/lease-reminder-preferences';
const gate=(check:()=>boolean)=>{try{return check()===true;}catch{return false;}};

/** Startup-only composition. Not called by the shared app.
 * A single host must own the complete namespace and inject independently
 * approved canonical authorities; a calendar grant is not edit permission.
 * Validate the entire configuration before adding any route. */
export function registerFleetLeaseHttpModule(r:Router,db:Db,o:FleetLeaseHttpOptions={}){
  if(o.enabled!==true)return;
  const production=o.allowProduction,calendar=o.calendar,prefs=o.preferences,budget=o.budget,intent=o.intent;
  if(db.driver!=='pg'||typeof production!=='function'||
    typeof calendar?.allow!=='function'||typeof calendar.authority?.read!=='function'||
    typeof calendar.authority?.stillCurrent!=='function'||
    typeof prefs?.allow!=='function'||typeof prefs.authority?.lock!=='function'||
    typeof prefs.authority?.stillCurrent!=='function'||!budget||!intent||
    !Buffer.isBuffer(budget.key)||!Buffer.isBuffer(intent.key)||
    budget.key.equals(intent.key))
    throw Error('Fleet lease HTTP module configuration unavailable');
  // Keep the same aggregate policy snapshot for both adapters.
  const budgetPolicy={...budget,key:Buffer.from(budget.key)};
  const calendarBudget=createFleetLeaseCalendarBudget(db,budgetPolicy);
  const preferenceBudget=createFleetLeasePreferenceBudget(db,budgetPolicy);
  const calendarGate=calendar.allow,preferenceGate=prefs.allow;
  const allowCalendar=()=>gate(production)&&gate(calendarGate);
  const allowPreferences=()=>gate(production)&&gate(preferenceGate);
  const calendarAuthority=calendar.authority,preferenceAuthority=prefs.authority;
  const intents=createFleetLeasePreferenceIntent(db,preferenceAuthority,{...intent,allow:allowPreferences});
  // Router.match finds an earlier exact or parameterized match. No shadowing.
  // Host must also prevent subsequent competing route registrations.
  for(const [method,path] of [['GET',calendarPath],['GET',preferencesPath],['POST',preferencesPath]] as const){
    if(r.match(method,path))throw Error('Fleet lease HTTP route collision');
  }
  registerFleetLeaseCalendarRoutes(r,db,{enabled:true,allowProductionRead:allowCalendar,
    authority:calendarAuthority,budget:calendarBudget});
  registerFleetLeaseReminderPreferenceRoutes(r,db,{enabled:true,allowProduction:allowPreferences,
    authority:preferenceAuthority,budget:preferenceBudget,intents});
}
