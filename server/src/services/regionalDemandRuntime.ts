import {createRegionalDemandCaptureRuntime} from './regionalDemandCaptureRuntime.ts';
import type {Db} from '../db/index.ts';
import {createRegionalDemandScopeRegistry} from './regionalDemandScopeRegistry.ts';

export type RegionalDemandRegistry=ReturnType<typeof createRegionalDemandScopeRegistry>;
type RuntimeOptions={production:boolean;sandbox:boolean;enabled?:string;scopesJson?:string};
type RuntimeResult={status:'enabled';registry:RegionalDemandRegistry}|{status:'disabled'|'invalid_configuration';registry:undefined};

// Deployment-only configuration. Never infer production from request data.
// Disable just this optional module on invalid configuration; do not leak raw JSON.
export function createRegionalDemandRuntime(db:Db,opts:RuntimeOptions):RuntimeResult{
  if(opts.production!==true||opts.sandbox!==false||opts.enabled!=='true')
    return {status:'disabled',registry:undefined};
  if(!opts.scopesJson||opts.scopesJson.length>65536)
    return {status:'invalid_configuration',registry:undefined};
  try{
    const config:unknown=JSON.parse(opts.scopesJson);
    return {status:'enabled',registry:createRegionalDemandScopeRegistry(db,true,'production',config)};
  }catch{
    return {status:'invalid_configuration',registry:undefined};
  }
}

type CaptureOptions={enabled?:string;intervalMs?:string};
type CaptureRuntime=ReturnType<typeof createRegionalDemandCaptureRuntime>;
type CaptureResult={status:'enabled';runtime:CaptureRuntime}|{status:'disabled'|'invalid_configuration';runtime:undefined};

// Independent opt-in: read-only reports may be enabled without writing any
// observations. A malformed capture configuration must not disable reports.
export function createRegionalDemandHostCapture(db:Db,demand:RuntimeResult,opts:CaptureOptions,
  onOutcome?:Parameters<typeof createRegionalDemandCaptureRuntime>[0]['onOutcome']):CaptureResult{
  if(opts.enabled!=='true'||demand.status!=='enabled'||db.driver!=='pg')
    return {status:'disabled',runtime:undefined};
  const raw=opts.intervalMs;
  if(typeof raw!=='string'||!/^[1-9][0-9]{3,6}$/.test(raw))
    return {status:'invalid_configuration',runtime:undefined};
  const intervalMs=Number(raw);
  if(String(intervalMs)!==raw||!Number.isSafeInteger(intervalMs)||intervalMs<1000||intervalMs>3600000)
    return {status:'invalid_configuration',runtime:undefined};
  return {status:'enabled',runtime:createRegionalDemandCaptureRuntime({
    enabled:true,environment:'production',intervalMs,registry:demand.registry,onOutcome
  })};
}
