import {createHash} from "node:crypto";
import type {Db,Queryable} from "../db/index.ts";
import type {AuthService} from "./auth.ts";
import type {LtvReadAuthority} from "./ltvFixedReport.ts";

export interface LtvAuthorityEnvironment {
  enabled:boolean; production:boolean; sandbox:boolean;
}
export interface LtvFinancialPermission {
  actorId:string; sessionId:string; scopeId:string; authorityEpoch:string;
  permission:"financial_analytics_ltv";
}
export interface LtvFinancialPermissionSource {
  // Independent durable owner/financial access policy, not cached role inference.
  // Epoch must be irreversible across revoke/regrant or scope reassignment.
  current(q:Queryable,input:Readonly<{actorId:string;sessionId:string}>):Promise<LtvFinancialPermission|null>;
}
interface LiveRow {
  actorId:string; status:string; roles:string[]; ownerId:string|null;
  previewUntil:unknown;
}
const key=(s:string)=>typeof s==="string"&&/^[A-Za-z0-9_.:-]{1,128}$/.test(s);
const uuid=(s:string)=>typeof s==="string"&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(s);
const hash=(s:string)=>typeof s==="string"&&/^[0-9a-f]{64}$/.test(s);
const sessionIdOf=(bearerHash:string)=>createHash("sha256").update("ltv-session-v1:"+bearerHash).digest("hex");

/** Existing canonical authentication revalidates the protected admin allowlist.
 * Existing DB rows independently fence expiry, revocation and preview.
 * Never grant financial rights from roles alone. No write or new session store.
 */
export function createLtvLiveAuthority(db:Db,auth:Pick<AuthService,"authenticateRealtimeSession">,
  permission:LtvFinancialPermissionSource,environment:()=>LtvAuthorityEnvironment){
  const enabled=()=>{const e=environment();return e.enabled===true&&e.production===true&&e.sandbox===false;};
  return async(actorId:string,bearerHash:string):Promise<LtvReadAuthority|null>=>{
    if(!enabled()||db.driver!=="pg"||!uuid(actorId)||!hash(bearerHash))return null;
    const validUser=async()=>{
      const u=await auth.authenticateRealtimeSession(bearerHash);
      return !!u&&u.id===actorId&&u.status==="active"&&u.owner_id===null&&
        u.roles.includes("admin")&&!u.roles.includes("moderator");
    };
    if(!await validUser())return null;
    const sessionId=sessionIdOf(bearerHash);
    const input=Object.freeze({actorId,sessionId});
    const result=await db.tx(async q=>{
      await q.query("set transaction isolation level repeatable read read only");
      const row=await q.one<LiveRow>(`
        select u.id::text as "actorId",u.status,u.roles,u.owner_id::text as "ownerId",
          u.admin_preview_until as "previewUntil"
        from sessions s join users u on u.id=s.user_id
        where s.token_hash=$1 and u.id=$2 and s.expires_at>clock_timestamp()
          and u.admin_preview_until is null`,[bearerHash,actorId]);
      if(!row||row.actorId!==actorId||row.status!=="active"||row.ownerId!==null||
        row.previewUntil!==null||!Array.isArray(row.roles)||!row.roles.includes("admin")||row.roles.includes("moderator"))return null;
      const p=await permission.current(q,input);
      if(!p||p.actorId!==actorId||p.sessionId!==sessionId||p.permission!=="financial_analytics_ltv"||
        !key(p.scopeId)||!key(p.authorityEpoch))return null;
      return {actorId,sessionId,scopeId:p.scopeId,authorityEpoch:p.authorityEpoch,
        permission:"financial_analytics_ltv" as const};
    });
    if(!result||!enabled()||!await validUser()||!enabled())return null;
    return result;
  };
}
