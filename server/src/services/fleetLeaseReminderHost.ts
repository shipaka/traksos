import type {Db} from '../db/index.ts';
import {createFleetLeaseReminderWorker,type LeaseReminderWorkerOptions} from './fleetLeaseReminderWorker.ts';

type Worker=NonNullable<ReturnType<typeof createFleetLeaseReminderWorker>>;
type LifecycleWorker=Pick<Worker,'start'|'stop'|'status'>;
type State='idle'|'checking'|'running'|'stopping'|'stopped'|'failed';
type Readiness={
  // Independent host-owned checks. The async check is a startup admission,
  // not a substitute for the live deployment/authority fence on every tick.
  preflight:()=>Promise<boolean>;
  stillReady:()=>boolean;
};
function gate(check:()=>boolean):boolean{try{return check()===true;}catch{return false;}}

/** One host instance, one worker lifecycle. Shutdown is irreversible, even
 * during startup. The host must await shutdown before closing its DB pool.
 * A failed drain is not reported as stopped and is never retried automatically.
 */
export function createLeaseReminderHostLifecycle(
  build:(allowed:()=>boolean)=>LifecycleWorker,readiness:Readiness
){
  if(typeof build!=='function'||typeof readiness?.preflight!=='function'||
    typeof readiness?.stillReady!=='function')throw Error('lease reminder host readiness');
  const preflight=readiness.preflight,ready=readiness.stillReady;
  let state:State='idle',closed=false;
  let startup:Promise<boolean>|null=null,drain:Promise<void>|null=null;
  const allowed=()=>!closed&&state==='running'&&gate(ready);
  const worker=build(allowed);
  if(!worker||typeof worker.start!=='function'||typeof worker.stop!=='function'||
    typeof worker.status!=='function')throw Error('lease reminder host worker');

  async function admit():Promise<boolean>{
    try{
      if(!gate(ready)||await preflight()!==true||closed||!gate(ready)){
        if(!closed)state='idle';
        return false;
      }
      state='running';
      if(worker.start()!==true){
        // A failed start must not be retried on an uncertain worker state.
        state='failed';
        return false;
      }
      if(!allowed()){
        if(!closed)state='failed';
        return false;
      }
      return true;
    }catch{
      if(!closed)state='failed';
      return false;
    }
  }
  function start():Promise<boolean>{
    if(closed||state!=='idle')return Promise.resolve(false);
    state='checking';
    // Store the promise before invoking untrusted host callbacks.
    startup=Promise.resolve().then(()=>closed?false:admit()).finally(()=>{startup=null;});
    return startup;
  }
  function shutdown():Promise<void>{
    if(drain)return drain;
    closed=true;state='stopping';
    const pending=startup;
    drain=Promise.resolve().then(async()=>{
      // Close the live fence synchronously above. Never start a second worker
      // or close the database while either admission or drain is outstanding.
      if(pending)await pending;
      await worker.stop();
      const last=worker.status();
      if(last.running!==false||last.busy!==false)throw Error('lease reminder drain incomplete');
      state='stopped';
    }).catch(()=>{
      state='failed';
      throw Error('lease reminder host drain failed');
    });
    return drain;
  }
  return {
    start,shutdown,
    status(){
      // Worker may independently stop after a gate closes. Do not equate
      // successful startup with a currently running worker.
      const current=worker.status();
      return {state,closed,workerRunning:current.running===true,workerBusy:current.busy===true};
    }
  };
}

export type LeaseReminderHostOptions={
  enabled?:boolean;
  readiness:Readiness;
  worker:LeaseReminderWorkerOptions;
};
/** Actual AD composition, deliberately unmounted. No fallback evidence,
 * automatic startup, production override or independent scheduler.
 */
export function createFleetLeaseReminderHost(db:Db,o?:LeaseReminderHostOptions){
  if(o?.enabled!==true)return null;
  if(db.driver!=='pg'||o.worker?.enabled!==true||
    typeof o.worker.allowProduction!=='function'||typeof o.worker.allowWorker!=='function')
    throw Error('lease reminder host configuration');
  const options={...o.worker};
  const production=options.allowProduction,worker=options.allowWorker;
  return createLeaseReminderHostLifecycle(allowed=>{
    const instance=createFleetLeaseReminderWorker(db,{
      ...options,allowProduction:()=>allowed()&&gate(production),
      allowWorker:()=>allowed()&&gate(worker)
    });
    if(!instance)throw Error('lease reminder worker disabled');
    return instance;
  },o.readiness);
}
