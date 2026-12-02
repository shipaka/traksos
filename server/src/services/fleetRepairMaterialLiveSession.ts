import {z} from 'zod';
import type {Queryable} from '../db/index.ts';
import {forbidden,type AuthUser} from '../http/router.ts';

const row=z.object({actor_id:z.string().uuid(),expiry:z.string().min(1).max(100),
  expiry_ms:z.string().regex(/^[0-9]{1,16}$/),roles:z.array(z.string().min(1).max(80)).min(1).max(32)}).strict();
const roleKey=(roles:readonly string[])=>JSON.stringify([...roles].sort());
export type MaterialLiveSession=Readonly<{actorId:string;expiry:string;expiresAtMs:number;roleKey:string}>;
export const materialSessionFingerprint=(s:MaterialLiveSession)=>JSON.stringify([s.actorId,s.expiry,s.expiresAtMs,s.roleKey]);

// Internal read-only fence using the actual AuthService session registry.
// This is NOT a historical financial permission grant.
export async function readFleetRepairMaterialLiveSession(q:Queryable,actor:AuthUser,sessionDigest:string):Promise<MaterialLiveSession>{
  if(!z.string().uuid().safeParse(actor.id).success||actor.status!=='active'||actor.owner_id!==null||
    !Array.isArray(actor.roles)||!actor.roles.includes('client')||actor.roles.includes('driver')||
    actor.roles.some(r=>r==='admin'||r==='moderator')||sessionDigest.length!==64||!/^[0-9a-f]{64}$/.test(sessionDigest))throw forbidden();
  const result=row.safeParse(await q.one(
    `select u.id as actor_id,s.expires_at::text as expiry,
            floor(extract(epoch from s.expires_at)*1000)::text as expiry_ms,u.roles
       from sessions s join users u on u.id=s.user_id
      where s.token_hash=$1 and s.user_id=$2 and s.expires_at>clock_timestamp()
        and u.status='active' and u.owner_id is null
        and 'client'=any(u.roles) and not ('driver'=any(u.roles))
        and not ('admin'=any(u.roles)) and not ('moderator'=any(u.roles))
        and u.deleted_at is null and u.delete_requested_at is null and u.admin_preview_until is null`,
    [sessionDigest,actor.id]));
  if(!result.success||result.data.actor_id!==actor.id||new Set(result.data.roles).size!==result.data.roles.length||
    roleKey(result.data.roles)!==roleKey(actor.roles))throw forbidden();
  const expiresAtMs=Number(result.data.expiry_ms);
  if(!Number.isSafeInteger(expiresAtMs)||expiresAtMs<=0)throw forbidden();
  return Object.freeze({actorId:actor.id,expiry:result.data.expiry,expiresAtMs,roleKey:roleKey(result.data.roles)});
}
