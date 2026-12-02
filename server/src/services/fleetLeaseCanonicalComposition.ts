import type {Db} from '../db/index.ts';
import type {Router} from '../http/router.ts';
import {registerFleetLeaseHttpModule,type FleetLeaseHttpOptions} from '../http/fleetLeaseHttpModule.ts';
import {fleetLeaseRootOwnerPreflight,lockFleetLeaseOrganization,fleetLeaseOwnerMembership} from './fleetLeaseOrganizationBoundary.ts';
import {createFleetLeaseOwnerReadAuthority,type LeaseOwnerReadPolicy} from './fleetLeaseOwnerReadAuthority.ts';
import {createFleetLeasePreferenceGrantPolicy,type LeasePreferenceApprovalVerifier} from './fleetLeasePreferenceGrantPolicy.ts';
import {createFleetLeaseReminderDeployment,type LeaseReminderDeploymentOptions} from './fleetLeaseReminderDeployment.ts';
import type {LeaseReminderWorkerOptions} from './fleetLeaseReminderWorker.ts';

type WorkerOptions=Omit<LeaseReminderDeploymentOptions,'enabled'|'worker'>&{
  worker:Omit<LeaseReminderWorkerOptions,'boundary'|'allowProduction'>;
};
export type FleetLeaseCanonicalOptions={
  enabled?:boolean;
  allowProduction:()=>boolean;
  allowCalendar:()=>boolean;
  allowPreferences:()=>boolean;
  calendarPolicy:LeaseOwnerReadPolicy;
  preferenceVerifier:LeasePreferenceApprovalVerifier;
  budget:NonNullable<FleetLeaseHttpOptions['budget']>;
  intent:NonNullable<FleetLeaseHttpOptions['intent']>;
  capability:NonNullable<FleetLeaseHttpOptions['capability']>;
  calendarCapability?:NonNullable<FleetLeaseHttpOptions['calendarCapability']>;
  reminder?:WorkerOptions;
};

/** Actual P12-06 + P12-07 owner composition for the root integrator.
 * No arbitrary organization boundary, request-selected scope or fallback.
 * Independent legal/document/epoch providers are mandatory, not supplied here.
 * No route registration, timers or SQL on construction. */
export function createFleetLeaseCanonicalComposition(db:Db,o?:FleetLeaseCanonicalOptions){
  if(o?.enabled!==true)return null;
  if(db.driver!=='pg'||typeof o.allowProduction!=='function'||typeof o.allowCalendar!=='function'||
    typeof o.allowPreferences!=='function'||typeof o.calendarPolicy?.selectOwner!=='function'||
    typeof o.calendarPolicy.allowPublication!=='function'||typeof o.calendarPolicy.verifiedDocuments!=='function'||
    typeof o.preferenceVerifier?.current!=='function'||!o.budget||!o.intent||!o.capability)
    throw Error('canonical fleet lease configuration unavailable');
  const production=o.allowProduction,calendarAllowed=o.allowCalendar,preferencesAllowed=o.allowPreferences;
  const gate=(fn:()=>boolean)=>{try{return fn()===true;}catch{return false;}};
  let closed=false,mounted=false,attempted=false;
  const allowProduction=()=>!closed&&gate(production);
  const allowCalendar=()=>allowProduction()&&gate(calendarAllowed);
  const allowPreferences=()=>allowProduction()&&gate(preferencesAllowed);
  // Reuse the canonical organization and owner membership boundary already
  // present in main. Membership is necessary, never sufficient legal proof.
  const boundary=Object.freeze({
    preflight:fleetLeaseRootOwnerPreflight,
    lockOrganization:lockFleetLeaseOrganization,
    membership:fleetLeaseOwnerMembership
  });
  const calendarAuthority=createFleetLeaseOwnerReadAuthority(o.calendarPolicy);
  const preferencePolicy=createFleetLeasePreferenceGrantPolicy(boundary,o.preferenceVerifier,allowPreferences);
  const budget={...o.budget,key:Buffer.from(o.budget.key)};
  const intent={...o.intent,key:Buffer.from(o.intent.key)};
  const capability={...o.capability,key:Buffer.from(o.capability.key)};
  const calendarCapability=o.calendarCapability?{...o.calendarCapability,key:Buffer.from(o.calendarCapability.key)}:undefined;
  // Construct/validate optional worker before mounting any route. It has its
  // own independent release approval and evidence gate. HTTP need not enable it.
  const reminder=o.reminder?createFleetLeaseReminderDeployment(db,{
    ...o.reminder,enabled:true,
    worker:{...o.reminder.worker,boundary,allowProduction:()=>mounted&&allowProduction()}
  }):null;
  return {
    mount(router:Router){
      if(closed||attempted)throw Error('canonical fleet lease mount already attempted');
      attempted=true;
      registerFleetLeaseHttpModule(router,db,{
        enabled:true,allowProduction,
        calendar:{allow:allowCalendar,authority:calendarAuthority},
        preferences:{allow:allowPreferences,boundary,policy:preferencePolicy},
        budget,intent,capability,calendarCapability
      });
      mounted=true;
    },
    async startReminder(){
      if(!mounted||closed||!reminder||!allowProduction())return false;
      return reminder.start();
    },
    async shutdown(){
      closed=true;
      if(reminder)await reminder.shutdown();
    },
    status(){return {mounted,closed,reminder:reminder?.status()??null};}
  };
}
