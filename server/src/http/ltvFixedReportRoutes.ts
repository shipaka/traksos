import { createHash } from "node:crypto";
import { bad, forbidden, HttpError, type Ctx, type Router } from "./router.ts";
import { readLtvFixedReport, type LtvFixedProvider, type LtvReadAuthority, type LtvExpectedBinding } from "../services/ltvFixedReport.ts";

export interface LtvFixedRouteDependencies {
  provider:LtvFixedProvider;
  // Must independently validate the exact live session, owner/admin financial
  // permission, non-demo environment, and current scope/authority epoch.
  authorize(ctx:Ctx,bearerHash:string):Promise<LtvReadAuthority|null>;
  now?:()=>number;
}
function expectedBinding(body:unknown):LtvExpectedBinding {
  if(!body||typeof body!=="object"||Array.isArray(body))
    throw bad("ltv_binding","Сначала проверьте доступ к отчёту");
  const b=body as Record<string,unknown>;
  if(Object.keys(b).length!==2||!Object.prototype.hasOwnProperty.call(b,"scopeKey")||
    !Object.prototype.hasOwnProperty.call(b,"generation")||
    typeof b.scopeKey!=="string"||typeof b.generation!=="string"||
    !/^[0-9a-f]{64}$/.test(b.scopeKey)||!/^[0-9a-f]{64}$/.test(b.generation))
    throw bad("ltv_binding","Сначала проверьте доступ к отчёту");
  return {scopeKey:b.scopeKey,generation:b.generation};
}
/** Optional, unmounted, default-off read-only POST. No unbound GET or filters.
 * POST avoids putting session-scoped metadata in URL/access logs. */
export function registerLtvFixedReport(r:Router,deps?:LtvFixedRouteDependencies) {
  if(!deps)return;
  r.post("/api/admin/analytics/observed-ltv",["admin"],async(c:Ctx)=>{
    if(!c.user?.roles.includes("admin"))throw forbidden();
    if(c.query.size!==0)throw bad("ltv_filters","Отчёт не принимает параметры");
    const expected=expectedBinding(c.body);
    const header=c.headers.authorization;
    if(typeof header!=="string"||!/^Bearer [A-Za-z0-9._~+\/=:-]{1,2048}$/.test(header))throw forbidden();
    const actorId=c.user.id;
    const tokenHash=createHash("sha256").update(header.slice(7)).digest("hex");
    const result=await readLtvFixedReport(deps.provider,async()=>{
      const a=await deps.authorize(c,tokenHash);
      return a?.actorId===actorId?a:null;
    },deps.now,expected);
    if(result.status==="denied")throw forbidden();
    if(result.status==="limited")throw new HttpError(429,"ltv_read_limit","Повторите позже");
    if(result.status!=="ok")return {status:"unavailable" as const};
    return {...result.report,scopeKey:result.presentation.scopeKey,generation:result.presentation.generation};
  });
}
