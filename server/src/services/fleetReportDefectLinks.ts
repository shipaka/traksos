import {z} from 'zod';
import type {Queryable} from '../db/index.ts';
import {bad,conflict,forbidden,notFound,type AuthUser} from '../http/router.ts';
import type {DriverReport} from '../domain/fleetDriverReport.ts';
import type {DefectSheetRevision} from '../domain/fleetDefectSheet.ts';

const uuid=z.string().uuid().transform(v=>v.toLowerCase());
export const reportDefectLinkInput=z.object({
  reportRevision:z.number().int().min(1).max(10000),
  sheetId:uuid,sheetRevision:z.number().int().min(1).max(10000),
  defectId:z.string().regex(/^[A-Za-z0-9_-]{1,100}$/),
}).strict();
type Scope={actor:AuthUser;organizationId:string;vehicleId:string};
export type ReportLinkGrant=Readonly<{
  actorId:string;organizationId:string;vehicleId:string;ownershipPeriodId:string;
  membershipId:string;legacyOwnerId:string;role:'owner'|'mechanic';
  assignmentId:string|null;canReadReports:boolean;canReadDefects:boolean;
  canLink:boolean;canReadTasks:boolean;
  // Exact authorized sources from the SAME verified ownership period.
  // Never take these IDs from an HTTP payload or infer them from legacy owner.
  sheetIds:readonly string[];taskIds:readonly string[];
}>;
export interface ReportLinkAuthorizer{
  // Resolve live membership, assignment, all section permissions and
  // canonical ownership period. Hold relevant locks during callback,
  // serialize mutations under the same org/vehicle lock as source writers.
  withAccess<T>(scope:Scope,write:boolean,run:(q:Queryable,g:ReportLinkGrant)=>Promise<T>):Promise<T>;
}
function scope(actor:AuthUser,organizationId:string,vehicleId:string):Scope{
  if(actor.status!=='active')throw forbidden();
  return {actor:{...actor,id:uuid.parse(actor.id)},organizationId:uuid.parse(organizationId),vehicleId:uuid.parse(vehicleId)};
}
function validate(s:Scope,g:ReportLinkGrant){
  if(g.actorId!==s.actor.id||g.organizationId!==s.organizationId||g.vehicleId!==s.vehicleId||
    !uuid.safeParse(g.ownershipPeriodId).success||!uuid.safeParse(g.membershipId).success||
    !uuid.safeParse(g.legacyOwnerId).success||!['owner','mechanic'].includes(g.role)||
    (g.role==='mechanic'&&!uuid.safeParse(g.assignmentId).success)||
    g.canReadReports!==true||g.canReadDefects!==true)throw forbidden();
}
const params=(g:ReportLinkGrant)=>[g.organizationId,g.vehicleId,g.ownershipPeriodId];
type LinkRow={id:string;report_revision:number;sheet_id:string;sheet_revision:number;defect_id:string;linked_at:Date|string};
type TaskRow={link_id:string;task_id:string;revision:number;status:string};
function projectLink(r:LinkRow){
  return {id:r.id,reportRevision:r.report_revision,sheetId:r.sheet_id,
    sheetRevision:r.sheet_revision,defectId:r.defect_id,linkedAt:r.linked_at};
}
export class FleetReportDefectLinks{
  constructor(private readonly acl:ReportLinkAuthorizer){}
  private async latestReport(q:Queryable,g:ReportLinkGrant,reportId:string){
    const row=await q.one<{snapshot:DriverReport}>(`
      select snapshot from fleet_driver_report_revisions
      where organization_id=$1 and vehicle_id=$2 and ownership_period_id=$3 and report_id=$4
      order by revision desc limit 1`,[...params(g),reportId]);
    if(!row)throw notFound('Сообщение не найдено');
    return row.snapshot;
  }
  async link(actor:AuthUser,organizationId:string,vehicleId:string,rawReportId:string,raw:unknown){
    const s=scope(actor,organizationId,vehicleId),reportId=uuid.parse(rawReportId);
    const b=reportDefectLinkInput.parse(raw);
    return this.acl.withAccess(s,true,async(q,g)=>{
      validate(s,g);
      if(g.canLink!==true)throw forbidden();
      const sheets=z.array(uuid).max(500).parse(g.sheetIds);
      if(!sheets.includes(b.sheetId))throw notFound('Ведомость не найдена');
      const report=await this.latestReport(q,g,reportId);
      // Verify exact existing inspection revision and defect independently.
      const sheet=await q.one<{snapshot:DefectSheetRevision;latest_revision:number}>(`
        select r.snapshot,(select max(revision) from fleet_defect_sheet_revisions
          where sheet_id=s.id) as latest_revision
        from fleet_defect_sheets s join fleet_defect_sheet_revisions r on r.sheet_id=s.id
        where s.organization_id=$1 and s.vehicle_id=$2 and s.owner_id=$3
          and s.id=$4 and r.revision=$5`,
        [g.organizationId,g.vehicleId,g.legacyOwnerId,b.sheetId,b.sheetRevision]);
      if(!sheet||sheet.snapshot.status!=='confirmed'||
        !sheet.snapshot.observation.defects.some(d=>d.id===b.defectId))throw notFound('Подтверждённый дефект не найден');
      const values=[...params(g),reportId,b.reportRevision,b.sheetId,b.sheetRevision,b.defectId];
      const existing=await q.one<LinkRow>(`
        select id,report_revision,sheet_id,sheet_revision,defect_id,linked_at
        from fleet_report_defect_links where organization_id=$1 and vehicle_id=$2
          and ownership_period_id=$3 and report_id=$4 and report_revision=$5
          and sheet_id=$6 and sheet_revision=$7 and defect_id=$8`,values);
      // Exact repeat is safe only while BOTH sources are still authorized.
      if(existing)return {item:projectLink(existing),replayed:true};
      if(report.revision!==b.reportRevision||sheet.latest_revision!==b.sheetRevision)
        throw conflict('stale_source_revision','Обновите сообщение и ведомость');
      if(!['reviewing','awaiting_owner'].includes(report.status))
        throw conflict('report_not_in_review','Связь добавляется при рассмотрении сообщения');
      const inserted=await q.one<LinkRow>(`
        insert into fleet_report_defect_links(organization_id,vehicle_id,ownership_period_id,
          report_id,report_revision,sheet_id,sheet_revision,defect_id,linked_by)
        values($1,$2,$3,$4,$5,$6,$7,$8,$9)
        returning id,report_revision,sheet_id,sheet_revision,defect_id,linked_at`,[...values,g.actorId]);
      if(!inserted)throw new Error('link missing');
      await q.query('insert into audit_log(actor_id,action,target,data) values($1,$2,$3,$4)',
        [g.actorId,'fleet.report_defect.linked',inserted.id,{reportId,reportRevision:b.reportRevision,
          sheetId:b.sheetId,sheetRevision:b.sheetRevision,defectId:b.defectId}]);
      return {item:projectLink(inserted),replayed:false};
    });
  }
  async list(actor:AuthUser,organizationId:string,vehicleId:string,rawReportId:string,rawAfter?:string){
    const s=scope(actor,organizationId,vehicleId),reportId=uuid.parse(rawReportId);
    const after=rawAfter===undefined?null:uuid.parse(rawAfter);
    return this.acl.withAccess(s,false,async(q,g)=>{
      validate(s,g);
      await this.latestReport(q,g,reportId);
      const sheets=z.array(uuid).max(500).parse(g.sheetIds);
      const rows=await q.query<LinkRow>(`
        select l.id,l.report_revision,l.sheet_id,l.sheet_revision,l.defect_id,l.linked_at
        from fleet_report_defect_links l join fleet_defect_sheets s on s.id=l.sheet_id
        where l.organization_id=$1 and l.vehicle_id=$2 and l.ownership_period_id=$3 and l.report_id=$4
          and s.organization_id=$1 and s.vehicle_id=$2 and s.owner_id=$5 and s.id=any($6::uuid[])
          and ($7::uuid is null or l.id>$7::uuid)
        order by l.id limit 21`,[...params(g),reportId,g.legacyOwnerId,sheets,after]);
      const page=rows.slice(0,20);
      let tasks:TaskRow[]=[];
      if(g.canReadTasks===true&&page.length){
        const ids=z.array(uuid).max(500).parse(g.taskIds);
        // Existing tasks only. Match all three immutable source fields, then
        // latest assignment. Never join by symptom text or by vehicle alone.
        tasks=await q.query<TaskRow>(`
          select l.id as link_id,t.id as task_id,r.revision,r.status
          from fleet_report_defect_links l
          join fleet_technical_tasks t on t.organization_id=l.organization_id
            and t.vehicle_id=l.vehicle_id and t.source_sheet_id=l.sheet_id
            and t.source_revision=l.sheet_revision and t.source_defect_id=l.defect_id
          join lateral (select revision,status,assignment_id from fleet_technical_task_revisions
            where task_id=t.id order by revision desc limit 1) r on true
          where l.id=any($1::uuid[]) and t.id=any($2::uuid[])
            and ($3::boolean or r.assignment_id=$4::uuid)
          order by l.id,t.id`,[page.map(x=>x.id),ids,g.role==='owner',g.assignmentId]);
      }
      const items=page.map(l=>({...projectLink(l),tasks:g.canReadTasks===true?
        {state:'available' as const,items:tasks.filter(t=>t.link_id===l.id).slice(0,10)
          .map(t=>({taskId:t.task_id,revision:t.revision,status:t.status})),
          truncated:tasks.filter(t=>t.link_id===l.id).length>10}:{state:'unavailable' as const}}));
      return {items,nextAfter:rows.length>20?items[items.length-1].id:null};
    });
  }
}
