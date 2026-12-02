import type {Db} from "../db/index.ts";
import type {AuthService} from "../services/auth.ts";
import {config,isProd} from "../config.ts";
import {createLtvStaffAuthority} from "../services/ltvStaffAuthority.ts";
import {LtvPublishedReleaseStore,type SharedAnalyticsReadBudget} from "../services/ltvPublishedReleaseStore.ts";
import {registerLtvStaffReportRoutes} from "./ltvStaffReportRoutes.ts";
import type {Router} from "./router.ts";

/** Candidate root adapter, not called in main. No fake production release. */
export function registerLtvStaffComposition(r:Router,options?:{
 enabled:boolean;db:Db;auth:Pick<AuthService,"authenticateRealtimeSession">;
 budget:SharedAnalyticsReadBudget;
 // Independent real deployment + disclosure approval, not just employment.
 releaseAllowed:()=>Promise<boolean>;
}):boolean{
 if(!options||options.enabled!==true||!isProd||config.sandboxInstance||options.db.driver!=="pg"||
    config.adminPhones.length!==1||typeof options.releaseAllowed!=="function")return false;
 const {db,auth,budget}=options;
 const ownerPhone=config.adminPhones[0];
 const excludedPhones=[...new Set([...config.moderatorPhones,config.insurerPrimaryPhone,
   config.recoveryContactPhone].filter(Boolean))];
 if(excludedPhones.includes(ownerPhone))return false;
 const releaseAllowed=async()=>options.enabled===true&&isProd&&!config.sandboxInstance&&
   config.adminPhones.length===1&&config.adminPhones[0]===ownerPhone&&
   await options.releaseAllowed()===true;
 return registerLtvStaffReportRoutes(r,{provider:new LtvPublishedReleaseStore(db,budget),
   authorize:createLtvStaffAuthority(db,auth,{ownerPhone,excludedPhones},releaseAllowed)});
}
