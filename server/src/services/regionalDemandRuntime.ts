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
