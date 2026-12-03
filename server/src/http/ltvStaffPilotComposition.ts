import type {Db} from "../db/index.ts";
import type {AuthService} from "../services/auth.ts";
import {config,isProd} from "../config.ts";
import {createLtvStaffAuthority} from "../services/ltvStaffAuthority.ts";
import {LtvPublishedReleaseStore} from "../services/ltvPublishedReleaseStore.ts";
import {LtvStaffPilotBudget} from "../services/ltvStaffPilotBudget.ts";
import {ltvPilotScope,ltvPilotRelease,ltvStaffPilotReady,validLtvPilotRun,type LtvStaffPilotOptions} from "../services/ltvStaffPilotReadiness.ts";
import {registerLtvStaffReportRoutes} from "./ltvStaffReportRoutes.ts";
import {ltvPilotLoopback} from "./ltvStaffPilotIngress.ts";
import type {Router} from "./router.ts";
export type {LtvStaffPilotOptions} from "../services/ltvStaffPilotReadiness.ts";

/** Separate opt-in fixture path. The production composition is NOT enabled
 * or weakened. No environment-driven mount and no synthetic fallback. */
export function registerLtvStaffVerticalPilot(r:Router,db:Db,auth:Pick<AuthService,"authenticateRealtimeSession">,
 platformEnabled:boolean,options?:LtvStaffPilotOptions):{ready:()=>Promise<boolean>}|null{
 if(isProd||config.sandboxInstance||!platformEnabled||db.driver!=="pg"||!options||
   !validLtvPilotRun(options.runId)||config.adminPhones.length!==1)return null;
 const run=options.runId,scope=ltvPilotScope(run),release=ltvPilotRelease(run),ownerPhone=config.adminPhones[0];
 const excludedPhones=[...new Set([...config.moderatorPhones,config.insurerPrimaryPhone,
   config.recoveryContactPhone].filter(Boolean))];
 if(excludedPhones.includes(ownerPhone))return null;
 const ready=async()=>!isProd&&!config.sandboxInstance&&config.adminPhones.length===1&&
   config.adminPhones[0]===ownerPhone&&await ltvStaffPilotReady(db,run);
 const read=createLtvStaffAuthority(db,auth,{ownerPhone,excludedPhones},ready);
 const store=new LtvPublishedReleaseStore(db,new LtvStaffPilotBudget(db,run));
 registerLtvStaffReportRoutes(r,{
  requestAllowed:c=>ltvPilotLoopback(c.req),
  authorize:async(actor,bearer,assignment)=>{
   const a=await read(actor,bearer,assignment);return a?.scopeId===scope?a:null;
  },
  provider:{
   source:store.source,approval:store.approval,
   reserveRead:a=>store.reserveRead(a),
   async selected(id){if(id!==scope)return null;const p=await store.selected(id);return p?.scope.releaseId===release?p:null;},
   authorizeDisclosure:i=>i.scopeId===scope&&i.releaseId===release?store.authorizeDisclosure(i):Promise.resolve(false)
  }
 });
 return {ready};
}
