import {createHash,randomUUID} from 'node:crypto';
import {z} from 'zod';
import type {Queryable} from '../db/index.ts';
import {bad,conflict,forbidden,notFound,type AuthUser} from '../http/router.ts';
import {driverReportCommand,submitReport,advanceReport,reportProjection,DriverReportError,
  type DriverReport,type ReportAccess} from '../domain/fleetDriverReport.ts';
import {projectReportAttention,attentionStates} from '../domain/fleetReportAttention.ts';
const uuid=z.string().uuid().transform(v=>v.toLowerCase());
const write=z.object({requestId:uuid,reportId:uuid.nullable(),expectedRevision:z.number().int().min(0).max(10000),
  command:driverReportCommand}).strict();
const filter=z.enum(['all','submitted','reviewing','awaiting_owner','closed']);
type Scope={actor:AuthUser;organizationId:string;vehicleId:string};
type Access=ReportAccess&{canRead:boolean};
type Row={snapshot:DriverReport};
export interface DriverReportAuthorizer{
  // Resolve current legal ownership period and live membership, verify the
  // driver's assignment or mechanic scope and section permission. Lock
  // org/vehicle/membership/assignment throughout callback; serialize writes.
  // Never infer legal ownership from the legacy account or request data.
  withAccess<T>(scope:Scope,write:boolean,run:(q:Queryable,a:Access)=>Promise<T>):Promise<T>;
}
function scope(actor:AuthUser,organizationId:string,vehicleId:string):Scope{
  if(actor.status!=='active')throw forbidden();
  return {actor:{...actor,id:uuid.parse(actor.id)},organizationId:uuid.parse(organizationId),vehicleId:uuid.parse(vehicleId)};
}
function validate(s:Scope,a:Access){
  if(a.canRead!==true||a.actorId!==s.actor.id||a.organizationId!==s.organizationId||
    a.vehicleId!==s.vehicleId||!uuid.safeParse(a.ownershipPeriodId).success||
    !uuid.safeParse(a.membershipId).success||!['driver','mechanic','owner'].includes(a.role))throw forbidden();
}
function params(a:Access){return [a.organizationId,a.vehicleId,a.ownershipPeriodId]}
function visible(r:DriverReport,a:Access){
  if(a.role==='driver'&&(r.reporterId!==a.actorId||r.reporterMembershipId!==a.membershipId))throw notFound('Сообщение не найдено');
}
function translate(e:unknown):never{
  if(e instanceof DriverReportError){
    if(e.code==='forbidden')throw forbidden();
    if(e.code==='invalid_time')throw bad(e.code,'Проверьте время наблюдения');
    throw conflict(e.code,'Состояние сообщения изменилось');
  }throw e;
}
export class FleetDriverReports{
  constructor(private readonly acl:DriverReportAuthorizer,private readonly now=()=>new Date()){}
  private async latest(q:Queryable,a:Access,id:string){
    const row=await q.one<Row>(`select snapshot from fleet_driver_report_revisions
      where organization_id=$1 and vehicle_id=$2 and ownership_period_id=$3 and report_id=$4
      order by revision desc limit 1`,[...params(a),id]);
    if(!row)throw notFound('Сообщение не найдено');
    visible(row.snapshot,a);return row.snapshot;
  }
  async mutate(actor:AuthUser,organizationId:string,vehicleId:string,raw:unknown){
    const s=scope(actor,organizationId,vehicleId),body=write.parse(raw),cmd=body.command;
    if((cmd.kind==='submit')!==(body.reportId===null)||(cmd.kind==='submit'&&body.expectedRevision!==0))
      throw bad('invalid_report_command','Проверьте команду и редакцию');
    const hash=createHash('sha256').update(JSON.stringify(body)).digest('hex');
    return this.acl.withAccess(s,true,async(q,a)=>{
      validate(s,a);
      if(cmd.kind==='submit'&&(a.role!=='driver'||!a.canSubmit))throw forbidden();
      if(['acknowledge','recommend'].includes(cmd.kind)&&(a.role!=='mechanic'||!a.canReview))throw forbidden();
      if(['resolve','return_for_review'].includes(cmd.kind)&&(a.role!=='owner'||!a.canDecide))throw forbidden();
      const replay=await q.one<Row&{request_hash:string}>(`select snapshot,request_hash from fleet_driver_report_revisions
        where organization_id=$1 and vehicle_id=$2 and ownership_period_id=$3 and actor_id=$4 and request_id=$5`,
        [...params(a),a.actorId,body.requestId]);
      if(replay){
        if(replay.request_hash!==hash)throw conflict('request_reused','Ключ запроса уже использован');
        const latest=await this.latest(q,a,replay.snapshot.id);
        // Return current view, not a superseded private snapshot.
        return {item:reportProjection(latest),replayed:true};
      }
      const at=this.now().toISOString();
      let item:DriverReport;
      try{
        if(cmd.kind==='submit'){
          item=submitReport(randomUUID(),cmd,a,at);
          await q.query(`insert into fleet_driver_reports(id,organization_id,vehicle_id,ownership_period_id,
            reporter_id,reporter_membership_id,created_at) values($1,$2,$3,$4,$5,$6,$7)`,
            [item.id,...params(a),a.actorId,a.membershipId,at]);
        }else item=advanceReport(await this.latest(q,a,body.reportId!),body.expectedRevision,cmd,a,at);
      }catch(e){translate(e)}
      await q.query(`insert into fleet_driver_report_revisions(report_id,organization_id,vehicle_id,ownership_period_id,
        revision,actor_id,request_id,request_hash,status,snapshot,changed_at)
        values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
        [item.id,...params(a),item.revision,a.actorId,body.requestId,hash,item.status,item,at]);
      await q.query('insert into audit_log(actor_id,action,target,data) values($1,$2,$3,$4)',
        [a.actorId,'fleet.driver_report.'+cmd.kind,item.id,{organizationId:a.organizationId,vehicleId:a.vehicleId,revision:item.revision}]);
      return {item:reportProjection(item),replayed:false};
    });
  }
  async list(actor:AuthUser,organizationId:string,vehicleId:string,input:{after?:string;status?:unknown}={}){
    const s=scope(actor,organizationId,vehicleId),after=input.after===undefined?null:uuid.parse(input.after);
    const status=filter.parse(input.status??'all');
    return this.acl.withAccess(s,false,async(q,a)=>{
      validate(s,a);
      const rows=await q.query<Row>(`
        select r.snapshot from fleet_driver_reports t
        join lateral (select snapshot,status from fleet_driver_report_revisions
          where report_id=t.id order by revision desc limit 1) r on true
        where t.organization_id=$1 and t.vehicle_id=$2 and t.ownership_period_id=$3
          and ($4::boolean or (t.reporter_id=$5 and t.reporter_membership_id=$6))
          and ($7='all' or r.status=$7)
          and ($8::uuid is null or t.id>$8::uuid)
        order by t.id limit 21`,[...params(a),a.role!=='driver',a.actorId,a.membershipId,status,after]);
      const items=rows.slice(0,20).map(r=>reportProjection(r.snapshot));
      return {items,nextAfter:rows.length>20?items[items.length-1].id:null,
        capabilities:{role:a.role,canSubmit:a.role==='driver'&&a.canSubmit===true,
          canReview:a.role==='mechanic'&&a.canReview===true,canDecide:a.role==='owner'&&a.canDecide===true,
          canReadHistory:a.role==='owner'}};
    });
  }
  // A scoped, current read projection, NOT a durable per-user notification.
  // Never publish aggregate counts from a cached ACL or previous employer.
  async attention(actor:AuthUser,organizationId:string,vehicleId:string){
    const s=scope(actor,organizationId,vehicleId);
    return this.acl.withAccess(s,false,async(q,a)=>{
      validate(s,a);
      if(a.role==='driver')throw forbidden();
      const allowed=a.role==='owner'?a.canDecide===true:a.canReview===true;
      const actionable=a.role==='owner'?['awaiting_owner']:['submitted','reviewing'];
      const now=this.now();
      type CountRow={status:string;n:string;urgent:string;actionable:string};
      type AttentionRow={counts:CountRow[];items:DriverReport[]};
      // Count all authorized open reports and retrieve a bounded preview in
      // one SQL snapshot. The current revision precedes ALL status filtering.
      const result=await q.one<AttentionRow>(`
        with latest as (
          select t.id,r.snapshot,r.status,r.changed_at
          from fleet_driver_reports t
          join lateral (select snapshot,status,changed_at from fleet_driver_report_revisions
            where report_id=t.id order by revision desc limit 1) r on true
          where t.organization_id=$1 and t.vehicle_id=$2 and t.ownership_period_id=$3
        ), open as (
          select * from latest where status=any($4::text[])
        ), counts as (
          select status,count(*)::text as n,
            count(*) filter(where snapshot->>'urgency'='urgent')::text as urgent,
            count(*) filter(where $5::boolean and status=any($6::text[]))::text as actionable
          from open group by status
        ), preview as (
          select * from open order by
            case when $5::boolean and status=any($6::text[]) then 0 else 1 end,
            case when snapshot->>'urgency'='urgent' then 0 else 1 end,
            changed_at,id limit 21
        )
        select coalesce((select jsonb_agg(to_jsonb(counts)) from counts),'[]'::jsonb) as counts,
          coalesce((select jsonb_agg(snapshot order by
            case when $5::boolean and status=any($6::text[]) then 0 else 1 end,
            case when snapshot->>'urgency'='urgent' then 0 else 1 end,
            changed_at,id) from preview),'[]'::jsonb) as items`,
        [...params(a),[...attentionStates],allowed,actionable]);
      if(!result)throw new Error('attention projection missing');
      const count=(status:string,field:'n'|'urgent'|'actionable')=>{
        const raw=result.counts.find(r=>r.status===status)?.[field]??'0';
        const value=Number(raw);
        if(!Number.isSafeInteger(value)||value<0)throw new Error('invalid attention count');
        return value;
      };
      const counts=attentionStates.map(status=>({status,total:count(status,'n'),
        urgent:count(status,'urgent'),needsAction:count(status,'actionable')}));
      return {asOf:now.toISOString(),counts,items:result.items.slice(0,20).map(r=>
        projectReportAttention(r,a.role,allowed,now)),truncated:result.items.length>20};
    });
  }
  async history(actor:AuthUser,organizationId:string,vehicleId:string,id:string,before=10001){
    const s=scope(actor,organizationId,vehicleId),reportId=uuid.parse(id);
    const cursor=z.number().int().min(1).max(10001).parse(before);
    return this.acl.withAccess(s,false,async(q,a)=>{
      validate(s,a);if(a.role!=='owner')throw forbidden();
      const latest=await this.latest(q,a,reportId);
      const rows=await q.query<Row>(`select snapshot from fleet_driver_report_revisions
        where organization_id=$1 and vehicle_id=$2 and ownership_period_id=$3 and report_id=$4
          and revision<$5 order by revision desc limit 21`,[...params(a),reportId,cursor]);
      const items=rows.slice(0,20).map(r=>r.snapshot);
      return {latestRevision:latest.revision,items,nextBefore:rows.length>20?items[items.length-1].revision:null};
    });
  }
}
