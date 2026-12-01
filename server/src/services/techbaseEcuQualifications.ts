import { randomUUID } from 'node:crypto';
import type { Db,Queryable } from '../db/index.ts';
import type { AuthUser } from '../http/router.ts';
import { bad,conflict,forbidden,notFound } from '../http/router.ts';
import { config } from '../config.ts';
import { sha256 } from '../util.ts';
import { qualificationStatus,qualificationReference,qualificationGrantDeadline,type QualificationEvent } from '../domain/techbaseEcuQualification.ts';

type User={id:string;phone:string;roles:string[];status:string;admin_preview_until:Date|null};
export type VerifiedQualificationEvidence={evidenceId:string;reviewerId:string;scope:'ecu_metadata_review';validUntil:Date};
/** Trusted transaction-local authority, not a document uploaded by the
 * administrator or reviewer. Verifies independent technical qualification,
 * binds the evidence to the exact account and checks current revocation.
 * Must not perform network calls or start another transaction. */
export type VerifyQualificationEvidence=(q:Queryable,evidenceId:string)=>Promise<VerifiedQualificationEvidence|null>;
const uuid=(x:string)=>/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(x);
function id(x:string){if(!uuid(x))throw bad('invalid_reviewer_id');return x.toLowerCase();}
function reason(x:string){const s=x.trim();if(s.length<10||s.length>500)throw bad('qualification_reason');return s;}
function revision(x:number){if(!Number.isSafeInteger(x)||x<0||x>=2147483647)throw bad('qualification_revision');return x;}
function evidenceId(x:string){if(!/^[A-Za-z0-9._:/-]{1,120}$/.test(x))throw bad('qualification_evidence');return x;}
export class TechbaseEcuQualifications{
  constructor(private db:Db,private verify:VerifyQualificationEvidence,private now:()=>Date=()=>new Date()){}
  private supported(){if(config.sandboxInstance||this.db.driver!=='pg')throw forbidden();}
  private async admin(q:Queryable,actor:AuthUser,token:string){
    this.supported();
    if(!token||!actor.roles.includes('admin'))throw forbidden();
    const u=await q.one<User>(`select u.id,u.phone,u.roles,u.status,u.admin_preview_until from users u
      join sessions s on s.user_id=u.id where u.id=$1 and s.token_hash=$2 and s.expires_at>now() for share of s,u`,[actor.id,sha256(token)]);
    if(!u||u.status!=='active'||u.admin_preview_until!==null||u.phone!==actor.phone||
      !u.roles.includes('admin')||u.roles.includes('moderator')||config.adminPhones.length!==1||
      !config.adminPhones.includes(u.phone)||JSON.stringify([...u.roles].sort())!==JSON.stringify([...actor.roles].sort()))throw forbidden();
    return u;
  }
  private async eligible(q:Queryable,reviewerId:string){
    const u=await q.one<User>('select id,phone,roles,status,admin_preview_until from users where id=$1 for share',[reviewerId]);
    if(!u||u.status!=='active'||u.admin_preview_until!==null||u.roles.some(r=>r==='admin'||r==='moderator')||
      !u.roles.some(r=>r==='master'||r==='service')||config.adminPhones.includes(u.phone)||
      config.moderatorPhones.includes(u.phone)||u.phone===config.insurerPrimaryPhone)throw forbidden('Требуется независимый специалист');
    const p=await q.one<{verification:string}>('select verification from performer_profiles where user_id=$1 for share',[reviewerId]);
    if(p?.verification!=='approved')throw forbidden('Профиль специалиста не подтверждён');
  }
  private async lock(q:Queryable,write:boolean){
    if(!await q.one('select generation from techbase_ecu_index_state where singleton=true'+(write?' for update':' for share')))throw Error('ecu_index_state_missing');
  }
  private async latest(q:Queryable,reviewerId:string){
    return q.one<QualificationEvent>(`select reviewer_id,revision,event_id,action,evidence_id,valid_until
      from techbase_ecu_qualification_events where reviewer_id=$1 order by revision desc limit 1 for share`,[reviewerId]);
  }
  private async evidence(q:Queryable,ref:string,reviewerId:string){
    const result=await this.verify(q,ref);
    if(!result||result.evidenceId!==ref||result.reviewerId!==reviewerId||result.scope!=='ecu_metadata_review'||
      !(result.validUntil instanceof Date)||!Number.isFinite(result.validUntil.getTime()))return null;
    return result;
  }
  /** Used by review and search inside the existing pointer lock. Latest
   * event only; re-grant never revives a task bound to an earlier grant ID. */
  async qualify(q:Queryable,reviewerId:string){
    this.supported();
    const reviewer=id(reviewerId);
    await this.lock(q,false);
    await this.eligible(q,reviewer);
    const e=await this.latest(q,reviewer),grant=qualificationReference(e,reviewer,this.now());
    if(!grant||!e?.evidence_id)return null;
    const evidence=await this.evidence(q,e.evidence_id,reviewer);
    if(!evidence||evidence.validUntil.getTime()<=this.now().getTime())return null;
    return {...grant,validUntil:new Date(Math.min(grant.validUntil.getTime(),evidence.validUntil.getTime()))};
  }
  async status(actor:AuthUser,token:string,reviewerId:string){
    return this.db.tx(async q=>{
      await this.admin(q,actor,token);await this.lock(q,false);
      const reviewer=id(reviewerId);
      if(!await q.one('select id from users where id=$1',[reviewer]))throw notFound();
      const e=await this.latest(q,reviewer);
      let eligible=false;
      try{await this.eligible(q,reviewer);eligible=true;}catch{/* fail closed */}
      const state=qualificationStatus(e,this.now());
      const current=eligible&&state==='active'&&e?.evidence_id
        ?await this.evidence(q,e.evidence_id,reviewer):null;
      const usable=!!current&&current.validUntil.getTime()>this.now().getTime();
      return {reviewerId:reviewer,revision:e?.revision??0,state,eligible,usable,
        reference:e?.event_id??null,validUntil:e?.valid_until??null};
    });
  }
  async grant(actor:AuthUser,token:string,input:{reviewerId:string;expectedRevision:number;evidenceId:string;validUntil:string;reason:string}){
    return this.db.tx(async q=>{
      const admin=await this.admin(q,actor,token);await this.lock(q,true);
      const reviewer=id(input.reviewerId),ref=evidenceId(input.evidenceId),why=reason(input.reason);
      if(reviewer===admin.id)throw forbidden();
      await this.eligible(q,reviewer);
      const previous=await this.latest(q,reviewer);
      if((previous?.revision??0)!==revision(input.expectedRevision))throw conflict('qualification_changed');
      // Renewal is a new grant, never an extension of old review authority.
      const evidence=await this.evidence(q,ref,reviewer);
      const until=new Date(input.validUntil);
      if(!evidence||!qualificationGrantDeadline(until,evidence.validUntil,this.now()))throw forbidden('Нет подтверждённого допуска на указанный срок');
      if(await q.one('select event_id from techbase_ecu_qualification_events where evidence_id=$1',[ref]))throw conflict('qualification_evidence_used');
      const eventId=randomUUID(),next=(previous?.revision??0)+1;
      await q.query(`insert into techbase_ecu_qualification_events(reviewer_id,revision,event_id,action,evidence_id,valid_until,actor_id,reason)
        values($1,$2,$3,'grant',$4,$5,$6,$7)`,[reviewer,next,eventId,ref,until,admin.id,why]);
      await q.query('insert into audit_log(actor_id,action,target,data) values($1,$2,$3,$4)',
        [admin.id,'techbase.ecu_qualification_grant',reviewer,{revision:next,reference:eventId,validUntil:until.toISOString(),evidenceId:ref,reason:why}]);
      return {reviewerId:reviewer,revision:next,state:'active',reference:eventId,validUntil:until};
    });
  }
  async revoke(actor:AuthUser,token:string,input:{reviewerId:string;expectedRevision:number;reason:string}){
    return this.db.tx(async q=>{
      const admin=await this.admin(q,actor,token);await this.lock(q,true);
      const reviewer=id(input.reviewerId),why=reason(input.reason),previous=await this.latest(q,reviewer);
      if(!previous||previous.revision!==revision(input.expectedRevision)||previous.action!=='grant')throw conflict('qualification_changed');
      const next=previous.revision+1,eventId=randomUUID();
      await q.query(`insert into techbase_ecu_qualification_events(reviewer_id,revision,event_id,action,actor_id,reason)
        values($1,$2,$3,'revoke',$4,$5)`,[reviewer,next,eventId,admin.id,why]);
      await q.query('insert into audit_log(actor_id,action,target,data) values($1,$2,$3,$4)',
        [admin.id,'techbase.ecu_qualification_revoke',reviewer,{revision:next,reference:eventId,previousReference:previous.event_id,reason:why}]);
      // Active pointer may remain for audit; the atomic read gate rejects
      // the old task reference on every subsequent search, with no fallback.
      return {reviewerId:reviewer,revision:next,state:'revoked',reference:eventId,validUntil:null};
    });
  }
}
