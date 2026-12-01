import { z } from 'zod';
import type { Db } from '../db/index.ts';
import { config } from '../config.ts';
import { sha256 } from '../util.ts';
import { bad, forbidden, parse, type Router, type AuthedCtx } from './router.ts';
import { readOwnerAttentionIncidentHint } from '../services/ownerAttentionIncidentHint.ts';

const path='/api/admin/owner-attention/incident-hint';
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const epoch=/^[A-Za-z0-9_-]{1,128}$/;
const bodySchema=z.object({
  source:z.literal('manual_intervention'),
  id:z.string().regex(uuid),
  updatedAt:z.number().int().min(0).max(8640000000000000),
}).strict();
type Identity={actorId:string;sessionHash:string};
type Grant={actorId:string;sessionHash:string;epoch:string};
type Policy={
  enabled:boolean;
  permanentOwnerId:string;
  authenticateSession:(hash:string)=>Promise<{id:string;status:string;roles:readonly string[]}|null>;
  // Must independently verify live owner-attention AND incident-review policy,
  // current session, deployment and immutable protected owner configuration.
  currentGrant:(identity:Identity)=>Promise<Grant|null>;
  // Shared durable actor/global admission. No local or per-epoch reset.
  reserveRead:(identity:Identity)=>Promise<boolean>;
};
const unavailable=()=>({status:'unavailable' as const});
function exactGrant(g:Grant|null,i:Identity):g is Grant {
  return !!g&&g.actorId===i.actorId&&g.sessionHash===i.sessionHash&&epoch.test(g.epoch);
}

/** Unmounted candidate. Register only alongside the existing owner-attention
 * module with its real live policy, canonical auth and shared admission.
 * POST is a read operation; response must use the existing no-store sender.
 */
export function registerOwnerAttentionIncidentHintRoutes(r:Router,db:Db,policy?:Policy){
  if(config.sandboxInstance||db.driver!=='pg'||policy?.enabled!==true||
    !uuid.test(policy.permanentOwnerId)||typeof policy.authenticateSession!=='function'||
    typeof policy.currentGrant!=='function'||typeof policy.reserveRead!=='function')return;
  if(r.match('POST',path))throw new Error('duplicate_incident_hint_route');
  r.post(path,['admin'],async(c:AuthedCtx)=>{
    if(c.query.toString())throw bad('invalid_query');
    if(c.user.status!=='active'||!c.user.roles.includes('admin')||c.user.id!==policy.permanentOwnerId)
      throw forbidden();
    // Only canonical 32-byte random bearer tokens in the authorization header.
    // No query credentials, caller-supplied actor or session hash.
    const header=c.headers.authorization;
    if(typeof header!=='string'||!/^Bearer [A-Za-z0-9_-]{43}$/.test(header))throw forbidden();
    const ref=parse(bodySchema,c.body);
    const identity={actorId:c.user.id,sessionHash:sha256(header.slice(7))};
    const authenticate=async()=>{
      const a=await policy.authenticateSession(identity.sessionHash);
      return a?.id===identity.actorId&&a.status==='active'&&a.roles.includes('admin');
    };
    try{
      if(!await authenticate())return unavailable();
      const grant=await policy.currentGrant({...identity});
      if(!exactGrant(grant,identity))return unavailable();
      const grantedEpoch=grant.epoch;
      if(await policy.reserveRead({...identity})!==true)return unavailable();
      const result=await readOwnerAttentionIncidentHint(db,policy,identity,ref);
      if(result.status==='unavailable')return result;
      const after=await policy.currentGrant({...identity});
      if(!exactGrant(after,identity)||after.epoch!==grantedEpoch||!await authenticate())return unavailable();
      return result;
    }catch{
      return unavailable();
    }
  });
}
