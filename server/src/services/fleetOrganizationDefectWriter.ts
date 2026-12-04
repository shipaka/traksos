// Staged organization writer, NOT mounted by createApp.
// An independent verified authority must provision the ownership period and
// supply a transaction-scoped, current edit/confirmation decision. Never
// substitute the legacy owner_id or technical vehicle grant for that authority.
import {createHash,randomUUID} from 'node:crypto';
import {z} from 'zod';
import type {Queryable} from '../db/index.ts';
import {bad,conflict,forbidden,notFound,type AuthUser} from '../http/router.ts';
import {createDefectSheet,reviseDefectSheet,confirmDefectSheet,DefectSheetError,
 type DefectAccess,type DefectSheetRevision} from '../domain/fleetDefectSheet.ts';

const uuid=z.string().uuid().transform(v=>v.toLowerCase());
const command=z.discriminatedUnion('kind',[
 z.object({kind:z.literal('create'),observation:z.unknown()}).strict(),
 z.object({kind:z.literal('revise'),sheetId:uuid,expectedRevision:z.number().int().min(1).max(10000),observation:z.unknown()}).strict(),
 z.object({kind:z.literal('confirm'),sheetId:uuid,expectedRevision:z.number().int().min(1).max(10000),note:z.unknown()}).strict()
]);
export type DefectWriterRequest=Readonly<{actor:AuthUser;organizationId:string;vehicleId:string}>;
export type DefectWriterGrant=Readonly<{
 actorId:string;organizationId:string;vehicleId:string;ownerId:string;
 periodId:string;membershipId:string;role:'owner'|'mechanic';
 canEdit:boolean;canConfirm:boolean;notBefore:string;
}>;
export interface DefectWriterAuthority{
 // Implementer must hold org -> vehicle -> accounts -> membership -> grant locks
 // throughout callback execution; may not construct grant from HTTP data.
 withAccess<T>(request:DefectWriterRequest,kind:'create'|'revise'|'confirm',
   write:(q:Queryable,grant:DefectWriterGrant)=>Promise<T>):Promise<T>;
}
type Row={snapshot:DefectSheetRevision};
function translate(e:unknown):never{
 if(e instanceof DefectSheetError){
  if(e.code==='forbidden')throw forbidden();
  if(e.code==='invalid_time')throw bad(e.code,'Проверьте время осмотра');
  throw conflict(e.code,'Редакция или состояние ведомости изменились');
 }
 throw e;
}
export class FleetOrganizationDefectWriter{
 constructor(private readonly authority:DefectWriterAuthority){}
 async mutate(raw:DefectWriterRequest,rawRequestId:string,rawCommand:unknown){
  const request={actor:raw.actor,organizationId:uuid.parse(raw.organizationId),vehicleId:uuid.parse(raw.vehicleId)};
  const requestId=uuid.parse(rawRequestId),cmd=command.parse(rawCommand);
  if(request.actor.status!=='active')throw forbidden();
  const hash=createHash('sha256').update(JSON.stringify(cmd)).digest('hex');
  return this.authority.withAccess(request,cmd.kind,async(q,g)=>{
   if(g.actorId!==request.actor.id||g.organizationId!==request.organizationId||g.vehicleId!==request.vehicleId||
     ![g.ownerId,g.periodId,g.membershipId].every(v=>uuid.safeParse(v).success)||
     !z.string().datetime({offset:true}).safeParse(g.notBefore).success||
     !['owner','mechanic'].includes(g.role)||
     (g.role==='owner')!==(g.actorId===g.ownerId)||
     (cmd.kind==='confirm'?(g.role!=='owner'||g.canConfirm!==true):g.canEdit!==true))throw forbidden();
   // Check persisted scope under the canonical outer locks. This period is
   // independent evidence supplied by an authorized cutover, not created here.
   const period=await q.one<{id:string;not_before:string}>(`select p.id,
     to_char(greatest(p.started_at,$8::timestamptz) at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as not_before
     from fleet_defect_organization_periods p
     join fleet_organizations o on o.id=p.organization_id and o.created_by=p.owner_id
     join vehicles v on v.id=p.vehicle_id and v.owner_id=p.owner_id
     join fleet_organization_memberships own on own.id=p.owner_membership_id and own.organization_id=p.organization_id
       and own.user_id=p.owner_id and own.member_role='owner' and own.ended_at is null
     join users u on u.id=p.owner_id and u.status='active' and u.deleted_at is null and u.delete_requested_at is null
       and u.admin_preview_until is null and u.owner_id is null and u.roles=array['client']::text[]
     join fleet_organization_memberships m on m.id=$5 and m.organization_id=p.organization_id
       and m.user_id=$6 and m.member_role=$7 and m.ended_at is null
     join users a on a.id=m.user_id and a.status='active' and a.deleted_at is null and a.delete_requested_at is null
       and a.admin_preview_until is null and a.owner_id is null and a.roles in (array['client']::text[],array['driver']::text[])
     where p.id=$1 and p.organization_id=$2 and p.owner_id=$3 and p.vehicle_id=$4 and p.invalidated_at is null
       and ($7='mechanic' or m.id=own.id) and greatest(p.started_at,$8::timestamptz)<=clock_timestamp()
     for update of p`,[g.periodId,g.organizationId,g.ownerId,g.vehicleId,g.membershipId,g.actorId,g.role,g.notBefore]);
   if(!period)throw forbidden();
   if(g.role==='mechanic'){
    // A verified edit decision must additionally correspond to the real,
    // current technical and read assignment, never the owner's raw scope.
    if(!await q.one(`select s.id from fleet_organization_vehicle_scopes s join fleet_defect_read_permissions r
      on r.vehicle_scope_id=s.id and r.owner_id=s.legacy_owner_id and r.revoked_at is null
      where s.membership_id=$1 and s.vehicle_id=$2 and s.legacy_owner_id=$3
        and s.revoked_at is null and s.invalidated_at is null
        and $4::timestamptz>=greatest(s.granted_at,r.granted_at) and r.organization_period_id=$5
      for share of s,r`,[g.membershipId,g.vehicleId,g.ownerId,g.notBefore,g.periodId]))throw forbidden();
   }
   const replay=await q.one<Row&{request_hash:string;visible:boolean}>(`select r.snapshot,c.request_hash,(s.created_at >= $4::timestamptz) as visible
     from fleet_defect_organization_commands c join fleet_defect_sheet_revisions r
       on r.sheet_id=c.sheet_id and r.revision=c.revision
     join fleet_defect_sheets s on s.id=c.sheet_id and s.organization_period_id=c.organization_period_id
     where c.organization_period_id=$1 and c.actor_id=$2 and c.request_id=$3`,[g.periodId,g.actorId,requestId,period.not_before]);
   if(replay){
    if(!replay.visible)throw conflict('request_scope_changed','Ключ относится к предыдущему разрешению');
    if(replay.request_hash!==hash)throw conflict('request_reused','Ключ запроса уже использован');
    return {item:replay.snapshot,replayed:true};
   }
   const stamp=await q.one<{at:string}>(`select to_char(clock_timestamp() at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as at`);
   if(!stamp)throw Error('Missing database clock');
   const at=stamp.at;
   const access:DefectAccess={actorId:g.actorId,ownerId:g.ownerId,vehicleId:g.vehicleId,
    canEdit:g.canEdit===true,canConfirm:g.role==='owner'&&g.canConfirm===true};
   let item:DefectSheetRevision;
   try{
    if(cmd.kind==='create')item=createDefectSheet(randomUUID(),cmd.observation,access,at);
    else{
     const current=await q.one<Row&{creator:string}>(`select r.snapshot,first.snapshot->>'observedBy' as creator
       from fleet_defect_sheets s join fleet_defect_sheet_revisions r on r.sheet_id=s.id
       join fleet_defect_sheet_revisions first on first.sheet_id=s.id and first.revision=1
       where s.id=$1 and s.organization_period_id=$2 and s.organization_id=$3 and s.owner_id=$4 and s.vehicle_id=$5
         and s.created_at >= $6::timestamptz order by r.revision desc limit 1`,
       [cmd.sheetId,g.periodId,g.organizationId,g.ownerId,g.vehicleId,period.not_before]);
     if(!current)throw notFound('Ведомость не найдена');
     if(g.role==='mechanic'&&(current.creator!==g.actorId||current.snapshot.status!=='draft'))throw forbidden();
     item=cmd.kind==='revise'?reviseDefectSheet(current.snapshot,cmd.expectedRevision,cmd.observation,access,at):
      confirmDefectSheet(current.snapshot,cmd.expectedRevision,cmd.note,access,at);
    }
   }catch(e){translate(e);}
   // Photos have independent authority and retention requirements; never
   // reuse legacy photo routes, IDs, or silently strip evidence.
   if(Date.parse(item.observation.observedAt)<Date.parse(period.not_before))
    throw bad('observation_before_scope','Осмотр раньше действующего периода или разрешения');
   if(item.observation.defects.some(d=>d.photoIds.length))throw bad('photo_authority_unavailable','Фото пока недоступны');
   if(cmd.kind==='create')await q.query(`insert into fleet_defect_sheets
     (id,owner_id,vehicle_id,created_at,organization_id,organization_period_id)
     values($1,$2,$3,$4,$5,$6)`,[item.sheetId,g.ownerId,g.vehicleId,at,g.organizationId,g.periodId]);
   await q.query(`insert into fleet_defect_sheet_revisions
     (sheet_id,owner_id,vehicle_id,revision,request_id,request_hash,snapshot,changed_at)
     values($1,$2,$3,$4,$5,$6,$7,$8)`,
     [item.sheetId,g.ownerId,g.vehicleId,item.revision,randomUUID(),hash,item,at]);
   await q.query(`insert into fleet_defect_organization_commands
     (organization_period_id,actor_id,request_id,request_hash,sheet_id,revision) values($1,$2,$3,$4,$5,$6)`,
     [g.periodId,g.actorId,requestId,hash,item.sheetId,item.revision]);
   await q.query('insert into audit_log(actor_id,action,target,data) values($1,$2,$3,$4)',
     [g.actorId,'fleet.organization_defect.'+cmd.kind,item.sheetId,{organizationId:g.organizationId,periodId:g.periodId,vehicleId:g.vehicleId,revision:item.revision}]);
   return {item,replayed:false};
  });
 }
}
