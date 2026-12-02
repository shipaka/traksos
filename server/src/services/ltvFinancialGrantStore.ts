import type {Queryable} from "../db/index.ts";
import type {LtvFinancialPermission,LtvFinancialPermissionSource} from "./ltvLiveAuthority.ts";

type GrantRow={
  actorId:string; revision:string; action:string; sessionId:string|null;
  scopeId:string|null; active:boolean;
};
const uuid=(s:unknown):s is string=>typeof s==="string"&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(s);
const hash=(s:unknown):s is string=>typeof s==="string"&&/^[0-9a-f]{64}$/.test(s);
const key=(s:unknown):s is string=>typeof s==="string"&&/^[A-Za-z0-9_.:-]{1,128}$/.test(s);
function revision(v:unknown):v is string{
  return typeof v==="string"&&/^[1-9][0-9]{0,18}$/.test(v)&&BigInt(v)<=BigInt("9223372036854775807");
}
/** Read only through the transaction provided by createLtvLiveAuthority.
 * No table installation, provisioning, write or cached fallback.
 * Critically, find the latest ACTOR revision before testing session,
 * action and expiry; an old grant must never resurrect.
 */
export class LtvFinancialGrantStore implements LtvFinancialPermissionSource {
  async current(q:Queryable,input:Readonly<{actorId:string;sessionId:string}>):Promise<LtvFinancialPermission|null>{
    const {actorId,sessionId}=input;
    if(!uuid(actorId)||!hash(sessionId))return null;
    const row=await q.one<GrantRow>(`
      select actor_id::text as "actorId", revision::text as revision, action,
        session_id as "sessionId",scope_id as "scopeId",
        coalesce(recorded_at<=clock_timestamp() and valid_until>clock_timestamp(),false) as active
      from (
        select actor_id,revision,action,session_id,scope_id,valid_until,recorded_at
        from ltv_security.financial_grant_events
        where actor_id=$1
        order by revision desc
        limit 1
      ) latest
      where not exists(select 1 from ltv_security.financial_staff_grant_bindings b
        where b.actor_id=latest.actor_id and b.revision=latest.revision)`,[actorId]);
    if(!row||row.actorId!==actorId||!revision(row.revision)||row.action!=="grant"||
      row.active!==true||row.sessionId!==sessionId||!key(row.scopeId))return null;
    return {actorId,sessionId,scopeId:row.scopeId,
      authorityEpoch:"grant:"+row.revision,permission:"financial_analytics_ltv"};
  }
}
