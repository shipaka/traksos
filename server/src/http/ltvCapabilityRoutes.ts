import {createHash} from "node:crypto";
import {bad,forbidden,HttpError,type Ctx,type Router} from "./router.ts";
import {readLtvFixedReport} from "../services/ltvFixedReport.ts";
import type {LtvFixedRouteDependencies} from "./ltvFixedReportRoutes.ts";

/** Discovery uses exactly the same disclosure gate as the report itself:
 * metadata about a withheld cohort must not leak via capability discovery.
 * No token, actor ID, source identifier, or financial metrics in the response.
 * Explicit opt-in registration only; the capability is not API authorization.
 */
export function registerLtvCapabilityRoute(r:Router,deps?:LtvFixedRouteDependencies){
  if(!deps)return;
  r.get("/api/admin/analytics/observed-ltv/capability",["admin"],async(c:Ctx)=>{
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
    if(result.status!=="ok"||result.report.currency!=="RUB")return {status:"unavailable" as const};
    return result.presentation;
  });
}
