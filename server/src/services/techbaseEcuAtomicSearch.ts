import type { Db,Queryable } from '../db/index.ts';
import type { AuthUser } from '../http/router.ts';
import { forbidden } from '../http/router.ts';
import { config } from '../config.ts';
import { readEcuSnapshot } from '../domain/techbaseEcuIndex.ts';
import { restrictEcuSnapshot, type EcuRowAccess } from '../domain/techbaseEcuAccess.ts';
import { ecuRowDigest,projectReviewedEcuRows } from '../domain/techbaseEcuSourceRights.ts';
import { latestSourceReviews } from './techbaseEcuSourceReviews.ts';
import { lookupEcu,type EcuQuery,type EcuLookupResult } from '../domain/techbaseEcuLookup.ts';
import { sha256 } from '../util.ts';

type LiveUser={id:string;phone:string;roles:string[];status:string;admin_preview_until:Date|null};
const denied=()=>({status:'unavailable' as const,compatibility:'unknown' as const,coverage:'unavailable' as const,candidates:[]});
/** Candidate replacement for the split source/ACL reader. All index and
 * rights writers must use the singleton lock protocol; no fallback. */
export type EcuReadGate=(q:Queryable,snapshotId:string,digest:string,generation:number)=>Promise<boolean>;
export type EcuSearchBudget=(user:AuthUser,ip:string)=>Promise<boolean>;
export class TechbaseEcuAtomicSearch{
  constructor(private db:Db,private admit:EcuSearchBudget,private review:EcuReadGate,
    private allowedRows:EcuRowAccess,private ready:(q:Queryable)=>Promise<boolean>,private now:()=>Date=()=>new Date()){}
  private async live(q:Queryable,actor:AuthUser,token:string):Promise<string[]>{
    if(!token||config.sandboxInstance||this.db.driver!=='pg')throw forbidden();
    const current=await q.one<LiveUser>(`select u.id,u.phone,u.roles,u.status,u.admin_preview_until
      from sessions s join users u on u.id=s.user_id
      where s.token_hash=$1 and s.expires_at>now() and u.id=$2 for share of s,u`,[sha256(token),actor.id]);
    if(!current||current.status!=='active'||current.admin_preview_until!==null||
      current.phone!==actor.phone||JSON.stringify([...current.roles].sort())!==JSON.stringify([...actor.roles].sort()))throw forbidden();
    if(config.insurerPrimaryPhone && current.phone===config.insurerPrimaryPhone)throw forbidden();
    if(current.roles.includes('admin')){
      if(config.adminPhones.length!==1||!config.adminPhones.includes(current.phone)||current.roles.includes('moderator'))throw forbidden();
      return ['admin'];
    }
    if(current.roles.includes('moderator')){
      if(!config.moderatorPhones.includes(current.phone))throw forbidden();
      return ['moderator'];
    }
    const roles=current.roles.filter(r=>r==='master'||r==='service');
    if(!roles.length)throw forbidden();
    const profile=await q.one<{verification:string}>('select verification from performer_profiles where user_id=$1 for share',[actor.id]);
    if(profile?.verification!=='approved')throw forbidden();
    return roles;
  }
  async available(actor:AuthUser,token:string):Promise<boolean>{
    try{return await this.db.tx(async q=>{await this.live(q,actor,token);
      return await this.ready(q)&&!!await q.one('select generation from techbase_ecu_index_state where singleton=true for share');});}
    catch{return false;}
  }
  async search(actor:AuthUser,token:string,ip:string,input:EcuQuery):Promise<EcuLookupResult>{
    if(!token||config.sandboxInstance||this.db.driver!=='pg'||!await this.admit(actor,ip))throw forbidden();
    return this.db.tx(async q=>{
      const roles=await this.live(q,actor,token);
      if(!await this.ready(q))return denied();
      const pointer=await q.one<{active_id:string|null;generation:number}>('select active_id,generation from techbase_ecu_index_state where singleton=true for share');
      if(!pointer?.active_id)return denied();
      const raw=await q.one<{payload:unknown;payload_digest:string}>('select payload,payload_digest from techbase_ecu_snapshots where id=$1',[pointer.active_id]);
      const today=this.now().toISOString().slice(0,10);
      const snapshot=raw&&readEcuSnapshot(raw.payload,raw.payload_digest,today);
      if(!snapshot||!raw||!await this.review(q,pointer.active_id,raw.payload_digest,pointer.generation))return denied();
      // Authorize exact row identities, not document IDs: a licence may cover
      // only certain part numbers or revisions in the same catalogue document.
      const permitted=await this.allowedRows(q,actor,snapshot.rows.map(ecuRowDigest));
      const scoped=restrictEcuSnapshot(snapshot,permitted);
      if(!scoped.rows.length)return denied();
      const reviews=await latestSourceReviews(q,scoped.rows.map(ecuRowDigest));
      const {index}=projectReviewedEcuRows(scoped,reviews,this.now().toISOString().slice(0,10));
      return lookupEcu(input,index,roles);
    });
  }
}
