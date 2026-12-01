import { createHash } from "node:crypto";
import { bad, forbidden, HttpError, type Ctx, type Router } from "./router.ts";
import { readLtvFixedReport, type LtvFixedProvider, type LtvReadAuthority } from "../services/ltvFixedReport.ts";

export interface LtvFixedRouteDependencies {
  provider:LtvFixedProvider;
  // Must independently validate the exact live session, owner/admin financial
  // permission, non-demo environment, and current scope/authority epoch.
  authorize(ctx:Ctx,bearerHash:string):Promise<LtvReadAuthority|null>;
  now?:()=>number;
}
/** Optional, unmounted, default-off route. Never accept report parameters. */
export function registerLtvFixedReport(r:Router,deps?:LtvFixedRouteDependencies) {
  if(!deps)return;
  r.get("/api/admin/analytics/observed-ltv",["admin"],async(c:Ctx)=>{
    if(!c.user?.roles.includes("admin"))throw forbidden();
    if(c.query.size!==0||c.rawBody)throw bad("ltv_filters","Отчёт не принимает параметры");
    const header=c.headers.authorization;
    if(typeof header!=="string"||!/^Bearer [A-Za-z0-9._~+\/=:-]{1,2048}$/.test(header))throw forbidden();
    const actorId=c.user.id;
    const tokenHash=createHash("sha256").update(header.slice(7)).digest("hex");
    const result=await readLtvFixedReport(deps.provider,async()=>{
      const a=await deps.authorize(c,tokenHash);
      return a?.actorId===actorId?a:null;
    },deps.now);
    if(result.status==="denied")throw forbidden();
    if(result.status==="limited")throw new HttpError(429,"ltv_read_limit","Повторите позже");
    if(result.status!=="ok")return {status:"unavailable" as const};
    return result.report;
  });
}
