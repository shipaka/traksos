import {createHash} from "node:crypto";
import {bad,forbidden,HttpError,type Ctx,type Router} from "./router.ts";
import {readLtvFixedReport,type LtvFixedProvider,type LtvExpectedBinding} from "../services/ltvFixedReport.ts";
import type {LtvStaffRead} from "../services/ltvStaffAuthority.ts";
export const LTV_STAFF_REPORT_ROUTE="/api/platform-staff/cabinet/:assignmentId/observed-ltv";
const uuid=(s:unknown):s is string=>typeof s==="string"&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(s);
const digest=(s:unknown):s is string=>typeof s==="string"&&/^[0-9a-f]{64}$/.test(s);
function binding(value:unknown):LtvExpectedBinding{
 if(!value||typeof value!=="object"||Array.isArray(value))throw bad("ltv_binding");
 const b=value as Record<string,unknown>;
 if(Object.keys(b).length!==2||!Object.hasOwn(b,"scopeKey")||!Object.hasOwn(b,"generation")||
  !digest(b.scopeKey)||!digest(b.generation))throw bad("ltv_binding");
 return {scopeKey:b.scopeKey,generation:b.generation};
}
export function registerLtvStaffReportRoutes(r:Router,deps?:{provider:LtvFixedProvider;authorize:LtvStaffRead;now?:()=>number;requestAllowed?:(c:Ctx)=>boolean}):boolean{
 if(!deps)return false;
 const handler=async(c:Ctx,discovery:boolean)=>{
   if(deps.requestAllowed&&deps.requestAllowed(c)!==true)throw forbidden();
   const id=c.params.assignmentId,u=c.user,h=c.headers.authorization;
   if(!u||!uuid(id)||typeof h!=="string"||!/^Bearer [A-Za-z0-9._~+\/=:-]{1,2048}$/.test(h))throw forbidden();
   if(c.query.size!==0||(discovery&&c.rawBody))throw bad("ltv_filters");
   const expected=discovery?undefined:binding(c.body);
   const bearerHash=createHash("sha256").update(h.slice(7)).digest("hex");
   const out=await readLtvFixedReport(deps.provider,async()=>{
     const a=await deps.authorize(u.id,bearerHash,id);
     return a?.actorId===u.id?a:null;
   },deps.now,expected);
   if(out.status==="denied")throw forbidden();
   if(out.status==="limited")throw new HttpError(429,"ltv_read_limit","Повторите позже");
   if(out.status!=="ok"||out.report.currency!=="RUB")return {status:"unavailable"};
   return discovery?out.presentation:{...out.report,scopeKey:out.presentation.scopeKey,generation:out.presentation.generation};
 };
 if(r.match("GET",LTV_STAFF_REPORT_ROUTE.replace(":assignmentId","00000000-0000-0000-0000-000000000001")+"/capability")||
    r.match("POST",LTV_STAFF_REPORT_ROUTE.replace(":assignmentId","00000000-0000-0000-0000-000000000001")))
    throw Error("LTV staff route collision");
 r.get(LTV_STAFF_REPORT_ROUTE+"/capability",true,c=>handler(c,true));
 r.post(LTV_STAFF_REPORT_ROUTE,true,c=>handler(c,false));
 return true;
}
