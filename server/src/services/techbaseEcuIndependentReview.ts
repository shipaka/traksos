import { randomUUID } from 'node:crypto';
import type { Db,Queryable } from '../db/index.ts';
import type { AuthUser } from '../http/router.ts';
import { bad,conflict,forbidden,notFound } from '../http/router.ts';
import { config } from '../config.ts';
import { sha256 } from '../util.ts';
import { readEcuSnapshot } from '../domain/techbaseEcuIndex.ts';
import { ecuRowDigest,projectReviewedEcuRows } from '../domain/techbaseEcuSourceRights.ts';
import { latestSourceReviews } from './techbaseEcuSourceReviews.ts';
import { reviewCanDecide,reviewCanPublish,reviewCanServe,reviewIsCurrent,type EcuReviewTask } from '../domain/techbaseEcuIndependentReview.ts';

type User={id:string;phone:string;roles:string[];status:string;admin_preview_until:Date|null};
type Pointer={generation:number;active_id:string|null};
type Snapshot={id:string;author_id:string;payload:unknown;payload_digest:string};
export type ReviewQualification={reviewerId:string;reference:string;validUntil:Date};
/** Owner-approved qualification source; not a role grant. Must be live,
 * revocable, independent of the draft author and scoped to ECU metadata. */
export type QualifyReviewer=(q:Queryable,reviewerId:string)=>Promise<ReviewQualification|null>;
const uuid=(x:string)=>/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(x);
const digest=(x:string)=>/^[a-f0-9]{64}$/.test(x);
function validId(x:string){if(!uuid(x))throw bad('invalid_review_id');return x.toLowerCase();}
function note(x:string){const s=x.trim();if(s.length<10||s.length>500)throw bad('review_reason');return s;}
function counter(x:number){if(!Number.isSafeInteger(x)||x<0||x>=2147483647)throw bad('invalid_revision');return x;}
function date(x:Date|string){return new Date(x).getTime();}

export class TechbaseEcuIndependentReview{
  constructor(private db:Db,private qualify:QualifyReviewer,private now:()=>Date=()=>new Date()){}
  private supported(){if(config.sandboxInstance||this.db.driver!=='pg')throw forbidden();}
  private today(){return this.now().toISOString().slice(0,10);}
  private async live(q:Queryable,actor:AuthUser,token:string):Promise<User>{
    this.supported();
    if(!token)throw forbidden();
    const u=await q.one<User>(`select u.id,u.phone,u.roles,u.status,u.admin_preview_until
      from sessions s join users u on u.id=s.user_id where s.token_hash=$1 and s.expires_at>now() and u.id=$2 for share of s,u`,[sha256(token),actor.id]);
    if(!u||u.status!=='active'||u.admin_preview_until!==null||u.phone!==actor.phone||
      JSON.stringify([...u.roles].sort())!==JSON.stringify([...actor.roles].sort()))throw forbidden();
    return u;
  }
  private async admin(q:Queryable,actor:AuthUser,token:string){
    const u=await this.live(q,actor,token);
    if(config.adminPhones.length!==1||!config.adminPhones.includes(u.phone)||!u.roles.includes('admin')||u.roles.includes('moderator'))throw forbidden();
    return u;
  }
  private async reviewer(q:Queryable,id:string,requiredRef?:string):Promise<ReviewQualification>{
    const u=await q.one<User>('select id,phone,roles,status,admin_preview_until from users where id=$1 for share',[id]);
    if(!u||u.status!=='active'||u.admin_preview_until!==null||u.roles.some(r=>r==='admin'||r==='moderator')||
      !u.roles.some(r=>r==='master'||r==='service')||config.adminPhones.includes(u.phone)||
      config.moderatorPhones.includes(u.phone)||u.phone===config.insurerPrimaryPhone)throw forbidden();
    const p=await q.one<{verification:string}>('select verification from performer_profiles where user_id=$1 for share',[id]);
    if(p?.verification!=='approved')throw forbidden('Требуется проверенный специалист');
    const grant=await this.qualify(q,id);
    if(!grant||grant.reviewerId!==id||!/^[A-Za-z0-9._:/-]{1,120}$/.test(grant.reference)||
      (requiredRef!==undefined&&grant.reference!==requiredRef)||!Number.isFinite(date(grant.validUntil))||
      date(grant.validUntil)<=this.now().getTime())throw forbidden('Нет действующего допуска к проверке ЭБУ');
    return grant;
  }
  private async pointer(q:Queryable,write:boolean){
    const p=await q.one<Pointer>('select generation,active_id from techbase_ecu_index_state where singleton=true'+(write?' for update':' for share'));
    if(!p)throw Error('ecu_index_state_missing');return p;
  }
  private async snapshot(q:Queryable,id:string){
    const s=await q.one<Snapshot>('select id,author_id,payload,payload_digest from techbase_ecu_snapshots where id=$1',[validId(id)]);
    const value=s&&readEcuSnapshot(s.payload,s.payload_digest,this.today());
    if(!s||!value)throw notFound('Снимок не найден или утратил актуальность');
    return {s,value};
  }
  private async task(q:Queryable,id:string){
    const t=await q.one<EcuReviewTask>('select * from techbase_ecu_review_tasks where id=$1',[validId(id)]);
    if(!t)throw notFound();return t;
  }
  private async event(q:Queryable,t:EcuReviewTask,actorId:string,action:string,reason:string,revision:number){
    await q.query('insert into techbase_ecu_review_events(task_id,revision,actor_id,action,reason) values($1,$2,$3,$4,$5)',
      [t.id,revision,actorId,action,reason]);
    await q.query('insert into audit_log(actor_id,action,target,data) values($1,$2,$3,$4)',
      [actorId,'techbase.ecu_review_'+action,t.id,{snapshotId:t.snapshot_id,digest:t.snapshot_digest,revision}]);
  }
  async assign(actor:AuthUser,token:string,input:{snapshotId:string;digest:string;reviewerId:string;expectedGeneration:number;reason:string}){
    return this.db.tx(async q=>{
      const admin=await this.admin(q,actor,token),p=await this.pointer(q,true);
      if(p.generation!==counter(input.expectedGeneration))throw conflict('index_changed');
      const {s}=await this.snapshot(q,input.snapshotId),reviewerId=validId(input.reviewerId);
      if(!digest(input.digest)||s.payload_digest!==input.digest)throw conflict('snapshot_changed');
      if(reviewerId===s.author_id||reviewerId===admin.id)throw forbidden('Проверяющий должен быть независимым');
      if(await q.one('select 1 from techbase_ecu_index_events where snapshot_id=$1 and action=\'publish\'',[s.id]))throw conflict('snapshot_already_published');
      if(await q.one('select id from techbase_ecu_review_tasks where snapshot_id=$1',[s.id]))throw conflict('review_exists');
      const grant=await this.reviewer(q,reviewerId);
      // Provisional 30-day maximum, never beyond the live qualification.
      const expiresAt=new Date(Math.min(date(grant.validUntil),this.now().getTime()+30*86400000));
      const t=await q.one<EcuReviewTask>(`insert into techbase_ecu_review_tasks(id,snapshot_id,snapshot_digest,author_id,reviewer_id,assigned_by,
        base_generation,qualification_ref,expires_at,state,revision) values($1,$2,$3,$4,$5,$6,$7,$8,$9,'pending',1) returning *`,
        [randomUUID(),s.id,s.payload_digest,s.author_id,reviewerId,admin.id,p.generation,grant.reference,expiresAt]);
      if(!t)throw Error('review_insert_failed');
      await this.event(q,t,admin.id,'assign',note(input.reason),1);
      return {id:t.id,state:t.state,revision:t.revision,expiresAt:t.expires_at};
    });
  }
  async available(actor:AuthUser,token:string):Promise<boolean>{
    try{return await this.db.tx(async q=>{
      const u=await this.live(q,actor,token);await this.pointer(q,false);await this.reviewer(q,u.id);return true;
    });}catch{return false;}
  }
  async adminStatus(actor:AuthUser,token:string,snapshotId:string){
    return this.db.tx(async q=>{
      const admin=await this.admin(q,actor,token),p=await this.pointer(q,false);
      const {s,value}=await this.snapshot(q,snapshotId);
      const t=await q.one<EcuReviewTask>('select * from techbase_ecu_review_tasks where snapshot_id=$1',[s.id]);
      const published=!!await q.one("select 1 from techbase_ecu_index_events where snapshot_id=$1 and action='publish'",[s.id]);
      const rights=projectReviewedEcuRows(value,await latestSourceReviews(q,value.rows.map(ecuRowDigest)),this.today());
      let qualified=false;
      if(t){try{await this.reviewer(q,t.reviewer_id,t.qualification_ref);qualified=true;}catch{/* fail closed */}}
      const canPublish=!!t&&qualified&&!published&&t.author_id===s.author_id&&
        reviewCanPublish(t,admin.id,s.id,s.payload_digest,p.generation,this.now())&&
        rights.counts.eligible===value.rows.length&&rights.index.coverage==='partial';
      return {snapshotId:s.id,digest:s.payload_digest,generation:p.generation,activeId:p.active_id,
        task:t?{id:t.id,reviewerId:t.reviewer_id,state:t.state,revision:t.revision,expiresAt:t.expires_at}:null,
        eligibleRows:rights.counts.eligible,totalRows:value.rows.length,canAssign:!t&&!published,canPublish};
    });
  }
  async queue(actor:AuthUser,token:string,offset:number){
    if(!Number.isSafeInteger(offset)||offset<0||offset>10000)throw bad('invalid_offset');
    return this.db.tx(async q=>{
      const u=await this.live(q,actor,token),p=await this.pointer(q,false);
      const grant=await this.reviewer(q,u.id);
      const items=await q.query<EcuReviewTask>(`select * from techbase_ecu_review_tasks
        where reviewer_id=$1 and qualification_ref=$4 and expires_at>now() and
          ((state='pending' and base_generation=$2) or (state='approved' and (base_generation=$2 or snapshot_id=$5)))
        order by created_at,id limit 51 offset $3`,[u.id,p.generation,offset,grant.reference,p.active_id]);
      return {items:items.slice(0,50).map(t=>({id:t.id,snapshotId:t.snapshot_id,digest:t.snapshot_digest,
        expiresAt:t.expires_at,revision:t.revision,state:t.state})),nextOffset:items.length>50?offset+50:null};
    });
  }
  async detail(actor:AuthUser,token:string,id:string){
    return this.db.tx(async q=>{
      const u=await this.live(q,actor,token),p=await this.pointer(q,false),t=await this.task(q,id);
      // Do not leak whether other reviewers' assignments exist.
      if(t.reviewer_id!==u.id||!reviewIsCurrent(t,this.now())||
        !(reviewCanDecide(t,u.id,p.generation,t.revision,this.now())||
          (t.state==='approved'&&(t.base_generation===p.generation||p.active_id===t.snapshot_id))))throw notFound();
      await this.reviewer(q,u.id,t.qualification_ref);
      const {s,value}=await this.snapshot(q,t.snapshot_id);
      if(s.payload_digest!==t.snapshot_digest||s.author_id!==t.author_id)throw conflict('snapshot_changed');
      return {id:t.id,digest:t.snapshot_digest,revision:t.revision,expiresAt:t.expires_at,state:t.state,snapshot:value};
    });
  }
  async decide(actor:AuthUser,token:string,input:{id:string;digest:string;expectedRevision:number;approve:boolean;reason:string}){
    return this.db.tx(async q=>{
      const u=await this.live(q,actor,token),p=await this.pointer(q,true),t=await this.task(q,input.id);
      if(t.reviewer_id!==u.id)throw notFound();
      if(!reviewCanDecide(t,u.id,p.generation,counter(input.expectedRevision),this.now())||t.snapshot_digest!==input.digest)throw conflict('review_changed');
      await this.reviewer(q,u.id,t.qualification_ref);
      const {s}=await this.snapshot(q,t.snapshot_id);
      if(s.payload_digest!==t.snapshot_digest||s.author_id!==t.author_id)throw conflict('snapshot_changed');
      const state=input.approve?'approved':'rejected',action=input.approve?'approve':'reject',next=t.revision+1;
      await q.query('update techbase_ecu_review_tasks set state=$2,revision=$3 where id=$1',[t.id,state,next]);
      await this.event(q,t,u.id,action,note(input.reason),next);
      return {id:t.id,state,revision:next};
    });
  }
  async withdraw(actor:AuthUser,token:string,input:{id:string;expectedRevision:number;reason:string}){
    return this.db.tx(async q=>{
      const u=await this.live(q,actor,token),p=await this.pointer(q,true),t=await this.task(q,input.id);
      // Assigned specialist may withdraw their own conclusion even after their
      // qualification expired; administrator may also withdraw for safety.
      if(u.id!==t.reviewer_id)await this.admin(q,actor,token);
      if(t.revision!==counter(input.expectedRevision)||!['pending','approved'].includes(t.state))throw conflict('review_changed');
      const next=t.revision+1;
      await q.query("update techbase_ecu_review_tasks set state='withdrawn',revision=$2 where id=$1",[t.id,next]);
      await this.event(q,t,u.id,'withdraw',note(input.reason),next);
      // Stop an active snapshot immediately; never restore an older version.
      if(p.active_id===t.snapshot_id){
        if(p.generation>=2147483647)throw conflict('index_generation_exhausted');
        const generation=p.generation+1;
        await q.query("insert into techbase_ecu_index_events(generation,snapshot_id,previous_id,action,actor_id,reason) values($1,$2,$2,'revoke',$3,$4)",
          [generation,t.snapshot_id,u.id,note(input.reason)]);
        await q.query('update techbase_ecu_index_state set generation=$1,active_id=null where singleton=true',[generation]);
        await q.query('insert into audit_log(actor_id,action,target,data) values($1,$2,$3,$4)',
          [u.id,'techbase.ecu_snapshot_revoke',t.snapshot_id,{generation,reviewTaskId:t.id}]);
      }
      return {id:t.id,state:'withdrawn',revision:next};
    });
  }
  /** Candidate alternative to the impossible two-admin rule. Only this
   * method publishes after independent specialist review AND source rights. */
  async publish(actor:AuthUser,token:string,input:{id:string;digest:string;expectedGeneration:number;reason:string}){
    return this.db.tx(async q=>{
      const admin=await this.admin(q,actor,token),p=await this.pointer(q,true);
      if(p.generation!==counter(input.expectedGeneration))throw conflict('index_changed');
      const {s,value}=await this.snapshot(q,input.id);
      const t=await q.one<EcuReviewTask>('select * from techbase_ecu_review_tasks where snapshot_id=$1',[s.id]);
      if(!t||t.author_id!==s.author_id||s.payload_digest!==input.digest||
        !reviewCanPublish(t,admin.id,s.id,input.digest,p.generation,this.now()))throw forbidden('Нет действующего независимого заключения');
      await this.reviewer(q,t.reviewer_id,t.qualification_ref);
      if(await q.one("select 1 from techbase_ecu_index_events where snapshot_id=$1 and action='publish'",[s.id]))throw conflict('snapshot_already_published');
      const rights=projectReviewedEcuRows(value,await latestSourceReviews(q,value.rows.map(ecuRowDigest)),this.today());
      if(rights.counts.eligible!==value.rows.length||rights.index.coverage!=='partial')throw conflict('source_reviews_incomplete');
      const next=p.generation+1,why=note(input.reason);
      await q.query("insert into techbase_ecu_index_events(generation,snapshot_id,previous_id,action,actor_id,reason) values($1,$2,$3,'publish',$4,$5)",
        [next,s.id,p.active_id,admin.id,why]);
      await q.query('update techbase_ecu_index_state set generation=$1,active_id=$2 where singleton=true',[next,s.id]);
      await q.query('insert into audit_log(actor_id,action,target,data) values($1,$2,$3,$4)',
        [admin.id,'techbase.ecu_snapshot_publish',s.id,{generation:next,previousId:p.active_id,reviewTaskId:t.id,reason:why}]);
      return {generation:next,activeId:s.id};
    });
  }
  /** Call INSIDE atomic search while pointer is locked FOR SHARE. Never
   * expose review metadata in specialist search output. */
  async mayServe(q:Queryable,snapshotId:string,digest:string,generation:number):Promise<boolean>{
    try{
      this.supported();
      const t=await q.one<EcuReviewTask>('select * from techbase_ecu_review_tasks where snapshot_id=$1',[snapshotId]);
      if(!t||!reviewCanServe(t,snapshotId,digest,generation,this.now()))return false;
      await this.reviewer(q,t.reviewer_id,t.qualification_ref);
      return reviewIsCurrent(t,this.now());
    }catch{return false;}
  }
}
