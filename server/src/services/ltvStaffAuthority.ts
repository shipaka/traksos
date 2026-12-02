import {createHash} from "node:crypto";
import type {Db} from "../db/index.ts";
import type {AuthService} from "./auth.ts";
import type {LtvReadAuthority} from "./ltvFixedReport.ts";

export type LtvStaffPolicy=Readonly<{ownerPhone:string;excludedPhones:readonly string[]}>;
export type LtvStaffRead=(actorId:string,bearerHash:string,assignmentId:string)=>Promise<LtvReadAuthority|null>;
const uuid=(s:unknown):s is string=>typeof s==="string"&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(s);
const hash=(s:unknown):s is string=>typeof s==="string"&&/^[0-9a-f]{64}$/.test(s);
const key=(s:unknown):s is string=>typeof s==="string"&&/^[A-Za-z0-9_.:-]{1,128}$/.test(s);
const phone=(s:unknown):s is string=>typeof s==="string"&&/^\+[0-9]{7,15}$/.test(s);
type Row={actorId:string;sessionId:string;assignmentId:string;revision:string;scopeId:string};
const sql=`
with latest as (
 select actor_id,revision,action,session_id,scope_id,valid_until,recorded_at
 from ltv_security.financial_grant_events where actor_id=$1
 order by revision desc limit 1
)
select g.actor_id::text as "actorId",g.session_id as "sessionId",
 a.id::text as "assignmentId",g.revision::text as revision,g.scope_id as "scopeId"
from latest g join ltv_security.financial_staff_grant_bindings b
 on b.actor_id=g.actor_id and b.revision=g.revision
join public.platform_staff_cabinet_assignments a on a.id=b.assignment_id and a.subject_id=g.actor_id
join public.users u on u.id=a.subject_id join public.users issuer on issuer.id=a.issuer_id
join public.sessions s on s.user_id=u.id and s.token_hash=$2
where a.id=$3 and a.staff_role='analyst' and a.accepted_at is not null
 and a.accepted_at<=g.recorded_at and a.ended_at is null
 and g.action='grant' and g.session_id=$4
 and g.recorded_at<=clock_timestamp() and g.valid_until>clock_timestamp()
 and s.expires_at>clock_timestamp() and not pg_is_in_recovery()
 and u.status='active' and u.deleted_at is null and u.delete_requested_at is null
 and u.owner_id is null and u.admin_preview_until is null
 and u.roles in (array['client']::text[],array['driver']::text[])
 and u.phone<>$5 and not (u.phone=any($6::text[]))
 and issuer.status='active' and issuer.deleted_at is null and issuer.delete_requested_at is null
 and issuer.owner_id is null and issuer.admin_preview_until is null
 and 'admin'=any(issuer.roles) and not ('moderator'=any(issuer.roles))
 and issuer.phone=$5
`;
/** Canonical #444 assignment + independent exact financial grant.
 * No global admin elevation, no role-based grant, no legacy fallback. */
export function createLtvStaffAuthority(db:Db,auth:Pick<AuthService,"authenticateRealtimeSession">,
 policy:LtvStaffPolicy,releaseAllowed:()=>Promise<boolean>):LtvStaffRead{
 const p=Object.freeze({ownerPhone:policy.ownerPhone,excludedPhones:Object.freeze([...policy.excludedPhones])});
 const configured=phone(p.ownerPhone)&&p.excludedPhones.length<=100&&p.excludedPhones.every(phone)&&!p.excludedPhones.includes(p.ownerPhone);
 return async(actorId,bearerHash,assignmentId)=>{
   if(!configured||db.driver!=="pg"||!uuid(actorId)||!uuid(assignmentId)||!hash(bearerHash))return null;
   try{
     if(await releaseAllowed()!==true)return null;
     const validUser=async()=>{
       const u=await auth.authenticateRealtimeSession(bearerHash);
       return !!u&&u.id===actorId&&u.status==="active"&&u.owner_id===null&&
         u.roles.length===1&&["client","driver"].includes(u.roles[0])&&phone(u.phone)&&
         u.phone!==p.ownerPhone&&!p.excludedPhones.includes(u.phone);
     };
     if(!await validUser())return null;
     const sessionId=createHash("sha256").update("ltv-session-v1:"+bearerHash).digest("hex");
     const row=await db.tx(async q=>{
       await q.query("set transaction isolation level repeatable read, read only");
       await q.query("set local statement_timeout = '5s'");
       return q.one<Row>(sql,[actorId,bearerHash,assignmentId,sessionId,p.ownerPhone,[...p.excludedPhones]]);
     });
     if(!row||row.actorId!==actorId||row.assignmentId!==assignmentId||row.sessionId!==sessionId||
       !key(row.scopeId)||typeof row.revision!=="string"||!/^[1-9][0-9]{0,18}$/.test(row.revision)||
       BigInt(row.revision)>9223372036854775807n)return null;
     if(!await validUser()||await releaseAllowed()!==true)return null;
     return {actorId,sessionId,scopeId:row.scopeId,
       authorityEpoch:"staff:"+assignmentId+":"+row.revision,permission:"financial_analytics_ltv"};
   }catch{return null;}
 };
}
