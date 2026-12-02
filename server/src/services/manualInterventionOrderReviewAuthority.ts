import type {Db,Queryable} from '../db/index.ts';
import type {OrderReviewEvidenceAuthority,OrderReviewEvidenceRequest} from './manualInterventionOrderReviewEvidence.ts';

// Server-only composition. The caller must supply the live protected
// configuration and an independent durable authority epoch/scope policy.
// A role string or a request-supplied scope is never sufficient.
export interface ReviewOwnerConfig {
  sandboxInstance:boolean;
  adminPhones:readonly string[];
}
export interface ReviewOwnerScopePolicy {
  allows(q:Queryable,request:OrderReviewEvidenceRequest):Promise<boolean>;
}
const uuid=(v:unknown):v is string=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const token=(v:unknown):v is string=>typeof v==='string'&&v.length>0&&v.length<=160&&v.trim()===v&&!/[\u0000-\u001f\u007f]/u.test(v);
const time=(v:unknown):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=0&&v<=8_640_000_000_000_000;
const copy=(r:OrderReviewEvidenceRequest):OrderReviewEvidenceRequest=>({...r,scope:{...r.scope}});
function valid(r:OrderReviewEvidenceRequest){
  return !!r&&uuid(r.actorId)&&typeof r.sessionHash==='string'&&/^[a-f0-9]{64}$/.test(r.sessionHash)&&
    token(r.authorityEpoch)&&!!r.scope&&token(r.scope.scopeId)&&time(r.scope.fromMs)&&time(r.scope.toMs)&&r.scope.fromMs<r.scope.toMs;
}
export function createManualInterventionOrderReviewAuthority(
  db:Db,readConfig:()=>ReviewOwnerConfig,policy:ReviewOwnerScopePolicy
):OrderReviewEvidenceAuthority{
  const ownerPhone=():string|null=>{
    const c=readConfig();
    if(!c||c.sandboxInstance!==false||!Array.isArray(c.adminPhones)||c.adminPhones.length!==1||
      typeof c.adminPhones[0]!=='string'||!/^\+[1-9][0-9]{6,14}$/.test(c.adminPhones[0]))return null;
    return c.adminPhones[0];
  };
  const check=async(q:Queryable,request:OrderReviewEvidenceRequest):Promise<boolean>=>{
    if(db.driver!=='pg'||!valid(request))return false;
    const r=copy(request);
    try{
      const phone=ownerPhone();
      if(!phone)return false;
      const row=await q.one<{allowed:boolean}>(`
        select exists(
          select 1 from sessions s join users u on u.id=s.user_id
          where s.token_hash=$1 and s.user_id=$2::uuid
            and s.expires_at>clock_timestamp()
            and u.phone=$3 and u.status='active' and u.deleted_at is null
            and u.admin_preview_until is null
            and u.roles @> array['admin']::text[]
            and not (u.roles && array['moderator']::text[])
        ) as allowed
      `,[r.sessionHash,r.actorId,phone]);
      if(row?.allowed!==true||ownerPhone()!==phone)return false;
      if(await policy.allows(q,copy(r))!==true)return false;
      return ownerPhone()===phone;
    }catch{return false;}
  };
  return {
    authorize:check,
    // Use a fresh transaction, not the previous repeatable-read snapshot.
    // This does not make authorization atomic with subsequent delivery.
    stillAuthorized:async(request)=>{
      if(db.driver!=='pg'||!valid(request))return false;
      const r=copy(request);
      try{return await db.tx(async q=>{
        await q.query('set transaction isolation level repeatable read read only');
        await q.query("set local statement_timeout = '5s'");
        return check(q,r);
      });}catch{return false;}
    }
  };
}
