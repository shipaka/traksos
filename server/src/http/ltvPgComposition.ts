import type {Db} from "../db/index.ts";
import type {AuthService} from "../services/auth.ts";
import {config,isProd} from "../config.ts";
import {LtvFinancialGrantStore} from "../services/ltvFinancialGrantStore.ts";
import {createLtvLiveAuthority} from "../services/ltvLiveAuthority.ts";
import {LtvPublishedReleaseStore,type SharedAnalyticsReadBudget} from "../services/ltvPublishedReleaseStore.ts";
import {registerLtvFixedReport,type LtvFixedRouteDependencies} from "./ltvFixedReportRoutes.ts";
import {registerLtvCapabilityRoute} from "./ltvCapabilityRoutes.ts";
import type {Router} from "./router.ts";

export interface LtvPgCompositionOptions {
  // Trusted startup configuration, never a request parameter. Explicit opt-in
  // only after independent source/ACL/disclosure review and schema installation.
  enabled:boolean;
  db:Db;
  auth:Pick<AuthService,"authenticateRealtimeSession">;
  // Must be the SAME durable global and per-actor budget as P11-20 and
  // other admin analytics, with the same approved limits and lock namespace.
  budget:SharedAnalyticsReadBudget;
}
/** Candidate wiring for the host, not called from the running application.
 * No table installation, default approvals, automatic publisher or fallback.
 */
export function registerLtvPgComposition(router:Router,options?:LtvPgCompositionOptions):boolean{
  if(!options||options.enabled!==true||!isProd||config.sandboxInstance||options.db.driver!=="pg")return false;
  const {db,auth,budget}=options;
  const readAuthority=createLtvLiveAuthority(db,auth,new LtvFinancialGrantStore(),
    ()=>({enabled:options.enabled===true,production:isProd,sandbox:config.sandboxInstance}));
  const provider=new LtvPublishedReleaseStore(db,budget);
  const deps:LtvFixedRouteDependencies={
    provider,
    async authorize(ctx,bearerHash){
      return ctx.user?readAuthority(ctx.user.id,bearerHash):null;
    },
  };
  registerLtvCapabilityRoute(router,deps);
  registerLtvFixedReport(router,deps);
  return true;
}
