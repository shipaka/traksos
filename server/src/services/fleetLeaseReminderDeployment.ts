import type {Db} from '../db/index.ts';
import {createFleetLeaseReminderStoragePreflight} from './fleetLeaseReminderStoragePreflight.ts';
import {createFleetLeaseReminderUniquenessPreflight} from './fleetLeaseReminderUniquenessPreflight.ts';
import {createFleetLeaseReminderGrantIntegrity} from './fleetLeaseReminderGrantIntegrity.ts';
import {createLeaseReminderReleaseGate,type LeaseReminderReleasePin,type LeaseReminderReleaseAuthority} from './fleetLeaseReminderReleaseGate.ts';
import {createFleetLeaseReminderHost} from './fleetLeaseReminderHost.ts';
import type {LeaseReminderWorkerOptions} from './fleetLeaseReminderWorker.ts';

export type LeaseReminderDeploymentOptions={
  enabled?:boolean;
  pin:LeaseReminderReleasePin;
  authority:LeaseReminderReleaseAuthority;
  worker:LeaseReminderWorkerOptions;
};
/** Actual composition of staged modules. No production mount, scheduler,
 * credentials, approval provider or automatic migration is supplied here. */
export function createFleetLeaseReminderDeployment(db:Db,o?:LeaseReminderDeploymentOptions){
  if(o?.enabled!==true)return null;
  if(db.driver!=='pg'||o.worker?.enabled!==true||
    typeof o.worker.allowProduction!=='function'||typeof o.worker.allowWorker!=='function'||
    !o.pin||!o.authority)throw Error('lease reminder deployment configuration');
  const pin=Object.freeze({...o.pin}),worker={...o.worker};
  const production=worker.allowProduction,workerAuthority=worker.allowWorker;
  const productionAllowed=()=>{try{return production()===true&&workerAuthority()===true;}catch{return false;}};
  let checkAuthority=()=>false;
  const policy={enabled:true,database:pin.database,schema:pin.schema,runtimeRole:pin.runtimeRole,
    allowInspection:()=>productionAllowed()&&checkAuthority()};
  const storage=createFleetLeaseReminderStoragePreflight(db,policy);
  const uniqueness=createFleetLeaseReminderUniquenessPreflight(db,policy);
  const grantIntegrity=createFleetLeaseReminderGrantIntegrity(db,policy);
  if(!storage||!uniqueness||!grantIntegrity)throw Error('lease reminder preflight unavailable');
  const release=createLeaseReminderReleaseGate(pin,o.authority,{
    storage:()=>storage.check(),uniqueness:()=>uniqueness.check(),grantIntegrity:()=>grantIntegrity.check()
  });
  checkAuthority=release.stillReady;
  // Any observed production denial during an active host is terminal:
  // independent approval must be re-established using a new host instance.
  let started=false;
  const live=()=>{
    if(!productionAllowed()){
      if(started)release.retire();
      return false;
    }
    return release.stillReady();
  };
  const host=createFleetLeaseReminderHost(db,{
    enabled:true,
    readiness:{preflight:async()=>{
      if(!live()||!await release.preflight()||!live())return false;
      started=true;
      return true;
    },stillReady:live},
    worker:{...worker,
      allowProduction:()=>live()&&release.allowedToRun(),
      allowWorker:()=>live()&&release.allowedToRun()}
  });
  if(!host)throw Error('lease reminder host unavailable');
  return {
    start:host.start,
    shutdown(){release.retire();return host.shutdown();},
    status:host.status
  };
}
