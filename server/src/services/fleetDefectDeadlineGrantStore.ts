import {randomUUID,createHash} from 'node:crypto';
import {z} from 'zod';
import type {Db,Queryable} from '../db/index.ts';
import {bad,conflict,forbidden,type AuthUser} from '../http/router.ts';
import {lockOrg,lockAccounts,owner,active} from './fleetOrganizationInvitations.ts';
import {readDefectDeadlineCohort,type DefectDeadlineGrantProvider as GrantProvider} from './fleetDefectDeadlineAuthority.ts';
import {readDefectDeadlineSession} from './fleetDefectDeadlineSession.ts';
type Cohort=Awaited<ReturnType<typeof readDefectDeadlineCohort>>;
const id=z.string().uuid().regex(/^[a-f0-9-]+$/);
const issueSchema=z.object({organizationId:id,membershipId:id,expectedGrantId:id.nullable(),expectedCohortStamp:z.string().regex(/^[a-f0-9]{64}$/).optional()}).strict();
const revokeSchema=z.object({organizationId:id,grantId:id}).strict();
const identity=(c:Readonly<Cohort>)=>JSON.stringify([c.actorId,c.organizationId,c.audience,c.membershipId,c.ownerMembershipId,c.ownerId,
  [...c.vehicles].sort((a,b)=>a.vehicleId.localeCompare(b.vehicleId)).map(v=>[v.vehicleId,v.scopeId])]);
export const defectGrantPreviewStamp=(c:Readonly<Cohort>,grantId:string|null,revision='0')=>createHash('sha256')
  .update(JSON.stringify([identity(c),grantId,revision])).digest('hex');
async function latestGrantRevision(q:Queryable,membershipId:string){
  const row=await q.one<{revision:string}>(`select revision::text as revision from fleet_defect_read_grants
    where membership_id=$1 order by revision desc limit 1`,[membershipId]);
  if(row===null)return '0';
  if(!row||typeof row.revision!=='string'||!(/^[1-9][0-9]{0,18}$/).test(row.revision))throw conflict('defect_grant_revision_unavailable');
  return row.revision;
}
type Header={id:string;organization_id:string;membership_id:string;owner_membership_id:string;actor_id:string;owner_id:string;audience:string};
type Vehicle={vehicle_id:string;scope_id:string|null};
// Concrete provider, only usable on approved schema. Receipt epoch is scoped
// to the explicit grant, not a replacement for the canonical bearer session.
export class FleetDefectDeadlineGrantProvider implements GrantProvider{
  async read(q:Queryable,actor:AuthUser,c:Readonly<Cohort>){
    if(actor.id!==c.actorId||actor.status!=='active')return null;
    const g=await q.one<Header>(`select id,organization_id,membership_id,owner_membership_id,actor_id,owner_id,audience
      from fleet_defect_read_grants where membership_id=$1 and organization_id=$2 and ended_at is null`,[c.membershipId,c.organizationId]);
    if(!g||!id.safeParse(g.id).success||g.organization_id!==c.organizationId||g.membership_id!==c.membershipId||
      g.owner_membership_id!==c.ownerMembershipId||g.actor_id!==c.actorId||g.owner_id!==c.ownerId||g.audience!==c.audience)return null;
    const rows=await q.query<Vehicle>(`select vehicle_id,scope_id from fleet_defect_read_grant_vehicles
      where grant_id=$1 order by vehicle_id limit 5001`,[g.id]);
    if(rows.length!==c.vehicles.length||rows.length>5000||new Set(rows.map(v=>v.vehicle_id)).size!==rows.length||
      rows.some(v=>!id.safeParse(v.vehicle_id).success||v.scope_id!==null&&!id.safeParse(v.scope_id).success))return null;
    const expected=JSON.stringify([...c.vehicles].sort((a,b)=>a.vehicleId.localeCompare(b.vehicleId)).map(v=>[v.vehicleId,v.scopeId]));
    if(JSON.stringify(rows.map(v=>[v.vehicle_id,v.scope_id]))!==expected)return null;
    return {...c,sessionEpoch:g.id,grantEpoch:g.id,vehicles:c.vehicles.map(v=>({...v,ownershipEpoch:g.id,defectReadEpoch:g.id}))};
  }
}
// Explicit internal approval policy, not inferred from assignment or role.
// Caller must authenticate a deliberate owner action and verify the policy.
// Never expose this store through a public route without approval.
export interface DefectReadGrantApproval{
  approve(q:Queryable,actor:AuthUser,cohort:Readonly<Cohort>):Promise<boolean>;
}
const targetActor=(userId:string):AuthUser=>({id:userId,phone:'',name:null,roles:[],status:'active',owner_id:null});
export class FleetDefectDeadlineGrantStore{
  constructor(private readonly db:Db,private readonly approval?:DefectReadGrantApproval){}
  async preview(actor:AuthUser,raw:unknown){
    if(this.db.driver!=='pg'||!this.approval)throw forbidden();
    const p=z.object({organizationId:id,membershipId:id}).strict().safeParse(raw);
    if(!p.success)throw bad('invalid_defect_grant_preview');
    const req=p.data;
    const read=()=>this.db.tx(async q=>{
      await q.query('set transaction isolation level repeatable read read only');
      const session=await readDefectDeadlineSession(q,actor);
      const own=await readDefectDeadlineCohort(q,actor,{organizationId:req.organizationId,audience:'owner'});
      const hint=await q.one<{user_id:string;member_role:'owner'|'mechanic'}>(
        "select user_id,member_role from fleet_organization_memberships where id=$1 and organization_id=$2 and ended_at is null",
        [req.membershipId,req.organizationId]);
      if(!hint||!['owner','mechanic'].includes(hint.member_role))throw forbidden();
      const c=await readDefectDeadlineCohort(q,targetActor(hint.user_id),{organizationId:req.organizationId,audience:hint.member_role});
      if(c.membershipId!==req.membershipId||c.ownerId!==actor.id||c.ownerMembershipId!==own.membershipId)throw forbidden();
      const g=await q.one<Header>("select id,organization_id,membership_id,owner_membership_id,actor_id,owner_id,audience from fleet_defect_read_grants where membership_id=$1 and ended_at is null",[c.membershipId]);
      if(g&&(!id.safeParse(g.id).success||g.organization_id!==c.organizationId||g.membership_id!==c.membershipId||g.owner_id!==actor.id))throw forbidden();
      const revision=await latestGrantRevision(q,c.membershipId);
      if(g&&revision==='0')throw conflict('defect_grant_revision_unavailable');
      const valid=g?!!await new FleetDefectDeadlineGrantProvider().read(q,targetActor(c.actorId),c):false;
      const vehicleCount=c.vehicles.length;
      const labels=vehicleCount>100||vehicleCount===0?[]:await q.query<{vehicleId:string;label:string}>(
        'select id as "vehicleId",concat_ws(\' \',brand,model,year::text) as label from vehicles where owner_id=$1 and id=any($2::uuid[]) order by id limit 101',
        [actor.id,c.vehicles.map(v=>v.vehicleId)]);
      if(vehicleCount<=100&&(labels.length!==vehicleCount||new Set(labels.map(v=>v.vehicleId)).size!==vehicleCount||
        labels.some(v=>!c.vehicles.some(x=>x.vehicleId===v.vehicleId)||typeof v.label!=='string'||!v.label.trim()||v.label.length>200)))throw conflict('defect_grant_cohort_changed');
      if(session!==await readDefectDeadlineSession(q,actor))throw forbidden();
      return {session,preview:{organizationId:c.organizationId,membershipId:c.membershipId,audience:c.audience,
        grantId:g?.id??null,state:g?(valid?'active':'stale'):'none',vehicleCount,
        complete:vehicleCount<=100,vehicles:labels,cohortStamp:defectGrantPreviewStamp(c,g?.id??null,revision)}};
    });
    const first=await read(),last=await read();
    if(JSON.stringify(first)!==JSON.stringify(last))throw conflict('defect_grant_cohort_changed');
    return first.preview;
  }
  async issue(actor:AuthUser,raw:unknown){
    if(this.db.driver!=='pg'||!this.approval)throw forbidden();
    const p=issueSchema.safeParse(raw);if(!p.success)throw bad('invalid_defect_read_grant');
    const req=p.data,grantId=randomUUID(),approval=this.approval;
    return this.db.tx(async q=>{
      await lockOrg(q,req.organizationId);
      const hint=await q.one<{user_id:string;member_role:'owner'|'mechanic'}>(`select user_id,member_role
        from fleet_organization_memberships where id=$1 and organization_id=$2 and ended_at is null`,[req.membershipId,req.organizationId]);
      if(!hint||!['owner','mechanic'].includes(hint.member_role))throw forbidden();
      const scope={organizationId:req.organizationId,audience:hint.member_role};
      const pre=await readDefectDeadlineCohort(q,targetActor(hint.user_id),scope);
      if(pre.ownerId!==actor.id||pre.membershipId!==req.membershipId)throw forbidden();
      // Canonical #345 lock order: org -> sorted vehicles -> sorted accounts.
      const ids=pre.vehicles.map(v=>v.vehicleId);
      if(ids.length){
        const locked=await q.query<{id:string}>(`select id from vehicles where owner_id=$1 and id=any($2::uuid[]) order by id for share`,[actor.id,ids]);
        if(locked.length!==ids.length||new Set(locked.map(v=>v.id)).size!==ids.length||locked.some(v=>!ids.includes(v.id)))throw conflict('defect_grant_cohort_changed');
      }
      const accounts=await lockAccounts(q,actor.id,hint.user_id);
      await owner(q,req.organizationId,accounts.get(actor.id));
      if(!active(accounts.get(hint.user_id)))throw forbidden();
      const session=await readDefectDeadlineSession(q,actor,true);
      const c=await readDefectDeadlineCohort(q,targetActor(hint.user_id),scope);
      if(identity(c)!==identity(pre)||c.ownerId!==actor.id)throw conflict('defect_grant_cohort_changed');
      const current=await q.one<{id:string}>(`select id from fleet_defect_read_grants
        where membership_id=$1 and ended_at is null for update`,[req.membershipId]);
      if((current?.id??null)!==req.expectedGrantId)throw conflict('defect_grant_revision_changed');
      if(req.expectedCohortStamp!==undefined){
        const revision=await latestGrantRevision(q,c.membershipId);
        if(current&&revision==='0')throw conflict('defect_grant_revision_unavailable');
        if(c.vehicles.length===0||c.vehicles.length>100||req.expectedCohortStamp!==defectGrantPreviewStamp(c,current?.id??null,revision))throw conflict('defect_grant_cohort_changed');
      }
      const safe:AuthUser={id:actor.id,phone:actor.phone,name:actor.name,roles:[...actor.roles],status:actor.status,owner_id:actor.owner_id};
      if(await approval.approve(q,safe,{...c,vehicles:c.vehicles.map(v=>({...v}))})!==true)throw forbidden();
      if(session!==await readDefectDeadlineSession(q,actor,true))throw forbidden();
      if(current){
        const ended=await q.one(`update fleet_defect_read_grants set ended_at=greatest(clock_timestamp(),issued_at),end_reason='replaced',ended_by=$2
          where id=$1 and ended_at is null returning id`,[current.id,actor.id]);
        if(!ended)throw conflict('defect_grant_revision_changed');
      }
      await q.query(`insert into fleet_defect_read_grants(id,organization_id,membership_id,owner_membership_id,actor_id,owner_id,audience)
        values($1,$2,$3,$4,$5,$6,$7)`,[grantId,c.organizationId,c.membershipId,c.ownerMembershipId,c.actorId,c.ownerId,c.audience]);
      if(c.vehicles.length)await q.query(`insert into fleet_defect_read_grant_vehicles(grant_id,vehicle_id,scope_id)
        select $1::uuid,x.vehicle_id,x.scope_id from unnest($2::uuid[],$3::uuid[]) as x(vehicle_id,scope_id)`,
        [grantId,c.vehicles.map(v=>v.vehicleId),c.vehicles.map(v=>v.scopeId)]);
      // New vehicle inserts are not blocked by these locks. Re-read exact
      // cohort; any later difference also denies every provider read.
      if(identity(await readDefectDeadlineCohort(q,targetActor(hint.user_id),scope))!==identity(c))throw conflict('defect_grant_cohort_changed');
      if(session!==await readDefectDeadlineSession(q,actor,true))throw forbidden();
      return {grantId,organizationId:c.organizationId,membershipId:c.membershipId,vehicleCount:c.vehicles.length};
    });
  }
  async revoke(actor:AuthUser,raw:unknown){
    if(this.db.driver!=='pg'||!this.approval)throw forbidden();
    const p=revokeSchema.safeParse(raw);if(!p.success)throw bad('invalid_defect_read_revocation');
    const req=p.data;
    return this.db.tx(async q=>{
      await lockOrg(q,req.organizationId);
      const accounts=await lockAccounts(q,actor.id);
      await owner(q,req.organizationId,accounts.get(actor.id));
      await readDefectDeadlineSession(q,actor,true);
      const g=await q.one<{id:string;owner_id:string;ended_at:unknown}>(`select g.id,g.owner_id,g.ended_at from fleet_defect_read_grants g
        join fleet_organizations o on o.id=g.organization_id and o.created_by=g.owner_id
        where g.id=$1 and g.organization_id=$2 for update of g`,[req.grantId,req.organizationId]);
      if(!g||g.owner_id!==actor.id)throw forbidden();
      if(g.ended_at===null)await q.query(`update fleet_defect_read_grants
        set ended_at=greatest(clock_timestamp(),issued_at),end_reason='revoked',ended_by=$2 where id=$1 and ended_at is null`,[g.id,actor.id]);
      await readDefectDeadlineSession(q,actor,true);
      return {grantId:g.id,revoked:true};
    });
  }
}
