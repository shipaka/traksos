import {createHash} from 'node:crypto';
import {z} from 'zod';
import type {Queryable} from '../db/index.ts';
import type {DefectPartsProviderAuthority} from './fleetDefectPartsHttpProvider.ts';

type Scope=Parameters<DefectPartsProviderAuthority['check']>[1];
type Operation=Parameters<DefectPartsProviderAuthority['check']>[3];
type Policy=Omit<DefectPartsProviderAuthority,'check'> & {
  // Independent canonical operation grant; must verify membership, exact
  // revision, current account role and monotonically changing source versions.
  check(q:Queryable,s:Scope,sessionHash:string,op:Operation):Promise<unknown>;
};
const permission=z.object({version:z.string().regex(/^[A-Za-z0-9_-]{1,160}$/),canRequestReview:z.boolean()}).strict();
const row=z.object({actor_id:z.string().uuid(),expiry:z.string().min(1).max(100)}).strict();
const digest=(v:string)=>createHash('sha256').update(v,'utf8').digest('hex');

export class FleetDefectPartsSessionAuthority implements DefectPartsProviderAuthority{
  constructor(private readonly policy:Policy){}
  private async session(q:Queryable,s:Scope,hash:string){
    // Use existing session storage, never a new authentication registry.
    // clock_timestamp prevents a long transaction from extending expiry.
    const value=row.safeParse(await q.one(
      `select u.id as actor_id,s.expires_at::text as expiry
         from sessions s join users u on u.id=s.user_id
        where s.token_hash=$1 and s.user_id=$2 and s.expires_at>clock_timestamp()
          and u.status='active'
          and (u.admin_preview_until is null or u.admin_preview_until>clock_timestamp())`,
      [hash,s.actorId]));
    return value.success&&value.data.actor_id===s.actorId?value.data:null;
  }
  async check(q:Queryable,s:Scope,bearer:string,op:Operation){
    if(!/^[A-Za-z0-9_-]{20,256}$/.test(bearer)||!['read','append','receipt'].includes(op))return null;
    const hash=digest(bearer),before=await this.session(q,s,hash);
    if(!before)return null;
    const grant=permission.safeParse(await this.policy.check(q,s,hash,op));
    if(!grant.success||op==='append'&&!grant.data.canRequestReview)return null;
    const after=await this.session(q,s,hash);
    if(!after||after.expiry!==before.expiry)return null;
    return {version:digest(JSON.stringify(['defect-parts-session-v1',hash,s.actorId,after.expiry,op,grant.data.version])),
      canRequestReview:grant.data.canRequestReview};
  }
  evidence(s:Scope,bearer:string){return this.policy.evidence(s,bearer);}
  canonicalDemand(q:Queryable,s:Scope){return this.policy.canonicalDemand(q,s);}
}
