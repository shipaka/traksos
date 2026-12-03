import type {Db,Queryable} from '../db/index.ts';
import type {AuthUser} from '../http/router.ts';
import {techBaseAudience,type TechAudience} from '../domain/techbase.ts';
import {TechRevisionLiveAuthority,type TechCanonicalPolicy} from './techRevisionAuthority.ts';
import type {TechLinkReadAuthority} from './techRevisionReadGate.ts';
import type {TechRevisionActor} from './techRevisionStore.ts';
import type {TechDocumentSearchPolicy} from './techDocumentSearchService.ts';

const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
type Row={id:string;phone:string;roles:string[]};
/** Lock users, sessions and approved performer row in that order. The
 * caller must reuse the actual canonical account allowlist policy, not an
 * independently maintained list. No preview, no inferred dual-role mode. */
export async function liveTechDocumentRoles(q:Queryable,actor:TechRevisionActor,
  accountAllowed:TechCanonicalPolicy['accountAllowed']):Promise<readonly string[]|null>{
  if(!uuid.test(actor?.userId??'')||!/^[a-f0-9]{64}$/.test(actor?.sessionId??''))return null;
  const u=await q.one<Row>(`select id,phone,roles from users where id=$1 and status='active'
    and deleted_at is null and delete_requested_at is null and admin_preview_until is null for share`,[actor.userId]);
  if(!u||u.id!==actor.userId||typeof u.phone!=='string'||!Array.isArray(u.roles)||u.roles.length!==1||
    !techBaseAudience(u.roles).length||accountAllowed(u.phone,u.roles)!==true)return null;
  const s=await q.one<{ok:number}>(`select 1 as ok from sessions where token_hash=$1 and user_id=$2
    and expires_at>clock_timestamp() for share`,[actor.sessionId,actor.userId]);
  if(s?.ok!==1)return null;
  if(u.roles[0]==='master'||u.roles[0]==='service'){
    const p=await q.one<{kind:string;verification:string}>(`select kind,verification from performer_profiles
      where user_id=$1 for share`,[u.id]);
    if(!p||p.kind!==u.roles[0]||p.verification!=='approved')return null;
  }
  return [...u.roles];
}
export class TechDocumentSearchAuthority implements TechDocumentSearchPolicy,TechLinkReadAuthority{
  private readonly canonical:TechRevisionLiveAuthority;
  constructor(private db:Db,private policy:TechCanonicalPolicy){
    if(db.driver!=='pg')throw Error('PostgreSQL required');
    this.canonical=new TechRevisionLiveAuthority(policy);
  }
  roles(q:Queryable,actor:TechRevisionActor){
    return liveTechDocumentRoles(q,actor,(phone,roles)=>this.policy.accountAllowed(phone,roles));
  }
  async authorize(actor:TechRevisionActor,user:AuthUser,audience:TechAudience){
    if(actor.userId!==user.id||user.status!=='active'||user.roles.length!==1)return false;
    return this.db.tx(async q=>{
      const roles=await this.roles(q,actor);
      return !!roles&&roles[0]===user.roles[0]&&techBaseAudience(roles).includes(audience);
    });
  }
  async authorizeCurrent(q:Queryable,input:Parameters<TechLinkReadAuthority['authorizeCurrent']>[1]){
    const roles=await this.roles(q,input.actor);
    if(!roles||!techBaseAudience(roles).includes(input.document.audience))return false;
    if(await this.canonical.authorizeCurrent(q,input)!==true)return false;
    const final=await this.roles(q,input.actor);
    return !!final&&final[0]===roles[0]&&techBaseAudience(final).includes(input.document.audience);
  }
}
