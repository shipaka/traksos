import {z} from 'zod';
import type {Queryable} from '../db/index.ts';
import type {MiniAnnotationProviders} from './miniReportAnnotationStore.ts';

const id=z.string().uuid().transform(v=>v.toLowerCase());
const targetSchema=z.object({actorId:id,reportOwnerId:id,reportId:id}).strict();
const scopeSchema=z.object({kind:z.enum(['truck','trailer']),id}).strict();
const epochSchema=z.object({
  ownerId:id, accountId:id, scope:scopeSchema, organizationId:id,
  authorityEpoch:z.string().regex(/^[A-Za-z0-9_-]{1,128}$/),
}).strict();
type Scope=z.infer<typeof scopeSchema>;
type EpochTarget={ownerId:string;accountId:string;scope:Scope};
type UserRow={id:string;owner_id:string|null;roles:string[];status:string;
  deleted_at:unknown;delete_requested_at:unknown;admin_preview_until:unknown};
type SubscriptionRow={owner_id:string;account_id:string;active:boolean};
type ReportScopeRow={garage_vehicle_id:string|null;garage_trailer_id:string|null;diagnostic_order_id:string|null};
export interface MiniOwnerAuthorityOptions {
  // Trusted server configuration, default off. Never derived from request body.
  enabled:boolean;
  sandboxInstance:boolean;
  // SHA256 of the current Mini subscription key from authenticated transport.
  // Never the raw key or a client-asserted hash.
  credentialHash:string;
  // Optional exact route preflight binding, required by composed pilot.
  expectedAccount?:{ownerId:string;accountId:string};
  // Existing authoritative organization/epoch service must lock its records,
  // bind exact owner/account/scope, and never reuse epochs after revocation.
  // No fallback to user ID, timestamps, or a hash of mutable current state.
  lockedEpoch(q:Queryable,target:EpochTarget):Promise<unknown>;
}
function scopeOf(row:ReportScopeRow|null):Scope|null {
  if(!row||row.diagnostic_order_id!==null)return null;
  if(row.garage_vehicle_id!==null && row.garage_trailer_id!==null)return null;
  const r=scopeSchema.safeParse(row.garage_vehicle_id!==null
    ? {kind:'truck',id:row.garage_vehicle_id}
    : {kind:'trailer',id:row.garage_trailer_id});
  return r.success?r.data:null;
}
export function miniReportOwnerAuthority(options:MiniOwnerAuthorityOptions):MiniAnnotationProviders['lockedAuthority']{
  return async(q,rawTarget)=>{
    const t=targetSchema.safeParse(rawTarget);
    if(!options.enabled||options.sandboxInstance||
      !/^[0-9a-f]{64}$/.test(options.credentialHash)||!t.success)return null;
    const target=t.data;
    // Phase C deliberately supports ONLY the owning client and their own
    // private report. A shared report or job assignment is not a grant.
    if(target.actorId!==target.reportOwnerId||
      (options.expectedAccount&&options.expectedAccount.ownerId!==target.actorId))return null;
    const user=await q.one<UserRow>(`select id::text as id,owner_id::text as owner_id,
      roles,status,deleted_at,delete_requested_at,admin_preview_until
      from users where id=$1::uuid for update`,[target.actorId]);
    if(!user||user.id!==target.actorId||user.owner_id!==null||user.status!=='active'||
      user.deleted_at!==null||user.delete_requested_at!==null||user.admin_preview_until!==null||
      !Array.isArray(user.roles)||!user.roles.includes('client')||user.roles.includes('driver'))return null;
    const sub=await q.one<SubscriptionRow>(`select owner_id,account_id::text as account_id,
      (expires_at>clock_timestamp() and revoked_at is null) as active
      from mini_subscriptions where owner_id=$1 and key_hash=$2 for update`,
      [target.actorId,options.credentialHash]);
    if(!sub||sub.owner_id!==target.actorId||sub.active!==true)return null;
    const account=id.safeParse(sub.account_id);
    if(!account.success||(options.expectedAccount&&options.expectedAccount.accountId!==account.data))return null;
    // Peek only at canonical association columns; the store obtains the report
    // lock and independently checks the exact association before append.
    const peek=await q.one<ReportScopeRow>(`select garage_vehicle_id::text as garage_vehicle_id,
      garage_trailer_id::text as garage_trailer_id,diagnostic_order_id::text as diagnostic_order_id
      from mini_private_reports where owner_id=$1 and id=$2::uuid`,
      [target.actorId,target.reportId]);
    const scope=scopeOf(peek);
    if(!scope)return null;
    const asset=scope.kind==='truck'
      ? await q.one<{id:string}>(`select id::text as id from vehicles
          where id=$1::uuid and owner_id=$2::uuid for update`,[scope.id,target.actorId])
      : await q.one<{id:string}>(`select id::text as id from garage_trailers
          where id=$1::uuid and owner_id=$2 and archived_at is null for update`,[scope.id,target.actorId]);
    if(asset?.id!==scope.id)return null;
    const e=epochSchema.safeParse(await options.lockedEpoch(q,{
      ownerId:target.actorId,accountId:account.data,scope,
    }));
    if(!e.success||e.data.ownerId!==target.actorId||e.data.accountId!==account.data||
      e.data.scope.kind!==scope.kind||e.data.scope.id!==scope.id)return null;
    // Recheck the locked credential after potentially waiting for asset/epoch
    // locks. The transaction store calls this entire provider again before write.
    const current=await q.one<SubscriptionRow>(`select owner_id,account_id::text as account_id,
      (expires_at>clock_timestamp() and revoked_at is null) as active
      from mini_subscriptions where owner_id=$1 and key_hash=$2 for update`,
      [target.actorId,options.credentialHash]);
    if(!current||current.owner_id!==target.actorId||current.account_id!==account.data||
      current.active!==true)return null;
    return {...target,organizationId:e.data.organizationId,scope,
      authorityEpoch:e.data.authorityEpoch,canAnnotate:true};
  };
}
