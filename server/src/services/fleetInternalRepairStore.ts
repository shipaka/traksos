import {z} from 'zod';
import type {Db,Queryable} from '../db/index.ts';
import {bad,conflict,forbidden,notFound,type AuthUser} from '../http/router.ts';
import {lockFleetDemandMutation} from './fleetDemandMutationGate.ts';
import {decodeFleetStockEvents,type StockStoredEvent} from './fleetOwnStockStore.ts';
import {projectFleetOwnStock} from '../domain/fleetOwnStock.ts';
import {verifyRepairMaterialDemand,assertIssueAttribution} from './fleetRepairMaterialEvidence.ts';
import {projectFleetInternalRepair,InternalRepairError,type InternalRepairEvent,type InternalRepairScope,type RepairReport} from '../domain/fleetInternalRepair.ts';
const id=z.string().uuid().transform(v=>v.toLowerCase()),ms=z.number().int().safe().nonnegative();
const note=z.string().trim().min(1).max(2000),description=z.string().trim().min(1).max(4000);
const scope=z.object({organizationId:id,vehicleId:id,repairId:id}).strict();
const labor=z.object({lineId:id,workerId:id,fromMs:ms,toMs:ms,description:note}).strict();
const material=z.object({lineId:id,skuId:id,issueId:id,quantity:z.number().int().min(1).max(1000000)}).strict();
const report=z.object({finishedAtMs:ms,workSummary:description,labor:z.array(labor).min(1).max(200),
  materials:z.array(material).max(200),evidenceRef:id}).strict();
const action=z.discriminatedUnion('kind',[
  z.object({kind:z.literal('opened'),description,defectIds:z.array(id).max(100),plannedEndMs:ms.nullable()}).strict(),
  z.object({kind:z.literal('started')}).strict(),
  z.object({kind:z.literal('reported'),report}).strict(),
  z.object({kind:z.literal('returned_for_revision'),reason:note}).strict(),
  z.object({kind:z.literal('confirmed'),basis:note,evidenceRef:id}).strict(),
  z.object({kind:z.literal('cancelled'),reason:note}).strict()
]);
export type InternalRepairAction=z.infer<typeof action>;
const command=z.object({eventId:id,expectedVersion:z.number().int().min(0).max(1000),action}).strict();
type Row={sequence:number;event_id:string;actor_id:string;at_ms:string|number;payload:unknown};
type Projection=ReturnType<typeof projectFleetInternalRepair>;
export interface FleetInternalRepairAuthorization{
  read(q:Queryable,actor:AuthUser,s:InternalRepairScope):Promise<void>;
  listVehicle?(q:Queryable,actor:AuthUser,s:Omit<InternalRepairScope,'repairId'>):Promise<void>;
  // Must verify vehicle ownership, exact defect links, own personnel,
  // actual work/time and source documents. Reject any disguised external
  // service. Confirmation is independent of the reporter and requires a
  // separate live grant and proof. Recheck at confirmation, not only report.
  write(q:Queryable,actor:AuthUser,s:InternalRepairScope,a:InternalRepairAction,previous:Projection|null):Promise<void>;
}
export function decodeFleetInternalRepairEvents(rows:readonly Row[]):InternalRepairEvent[]{
  if(rows.length>1000)throw conflict('internal_repair_history_limit');
  return rows.map((r,i)=>{
    const p=action.safeParse(r.payload),at=Number(r.at_ms);
    if(!p.success||r.sequence!==i+1||!id.safeParse(r.event_id).success||!id.safeParse(r.actor_id).success||
      !Number.isSafeInteger(at)||at<0)throw conflict('invalid_internal_repair_history');
    return {...p.data,id:r.event_id,actorId:r.actor_id,atMs:at};
  });
}
function project(s:InternalRepairScope,e:InternalRepairEvent[],now:number){
  try{return projectFleetInternalRepair(s,e,now);}
  catch(err){if(err instanceof InternalRepairError)throw conflict(err.code);throw err;}
}
// Attribute a whole, previously issued net quantity to this repair. A
// stock issue is not created here and cannot be shared between repairs.
// Partial material use requires a distinct issue/return before confirmation.
export async function verifyInternalRepairMaterials(q:Queryable,s:InternalRepairScope,r:RepairReport,now:number,defectIds:readonly string[]=[]){
  const groups=new Map<string,RepairReport['materials'][number][]>();
  for(const m of r.materials){const a=groups.get(m.skuId)??[];a.push(m);groups.set(m.skuId,a);}
  for(const skuId of [...groups.keys()].sort()){
    const rows=await q.query<StockStoredEvent>(`select sequence,event_id,actor_id,at_ms,payload from fleet_own_stock_events
      where organization_id=$1 and sku_id=$2 order by sequence limit 10001`,[s.organizationId,skuId]);
    let stock,events;
    try{events=decodeFleetStockEvents(rows);stock=projectFleetOwnStock({organizationId:s.organizationId,skuId},events,now);}
    catch{throw conflict('invalid_repair_stock_history');}
    if(!stock.initialized)throw conflict('repair_material_stock_unknown');
    for(const m of groups.get(skuId)!){
      const reservation=assertIssueAttribution(s,r,m,stock,events);
      await verifyRepairMaterialDemand(q,s,skuId,reservation.demandRef,defectIds);
      const existing=await q.one('select issue_id from fleet_internal_repair_material_links where organization_id=$1 and sku_id=$2 and issue_id=$3',
        [s.organizationId,skuId,m.issueId]);
      if(existing)throw conflict('repair_material_already_attributed');
      // Linking is not an inventory movement. A later return is blocked
      // until a separate reviewed correction procedure is implemented.
    }
  }
}
// Caller holds the common organization lock. This index contains only
// confirmed labor, never schedules or draft reports. No payroll operation.
export async function attributeConfirmedLabor(q:Queryable,s:InternalRepairScope,r:RepairReport){
  for(const l of [...r.labor].sort((a,b)=>a.workerId.localeCompare(b.workerId)||a.fromMs-b.fromMs||a.lineId.localeCompare(b.lineId))){
    const overlap=await q.one(`select line_id from fleet_internal_repair_labor_links
      where organization_id=$1 and worker_id=$2 and from_ms<$4 and to_ms>$3 limit 1`,
      [s.organizationId,l.workerId,l.fromMs,l.toMs]);
    if(overlap)throw conflict('repair_worker_time_already_attributed');
    if(!await q.one(`insert into fleet_internal_repair_labor_links
      (organization_id,vehicle_id,repair_id,line_id,worker_id,from_ms,to_ms)
      values($1,$2,$3,$4,$5,$6,$7) on conflict do nothing returning line_id`,
      [s.organizationId,s.vehicleId,s.repairId,l.lineId,l.workerId,l.fromMs,l.toMs]))
      throw conflict('repair_labor_already_attributed');
  }
}
export class FleetInternalRepairStore{
  constructor(private readonly db:Db,private readonly acl?:FleetInternalRepairAuthorization,private readonly clock:()=>number=Date.now){}
  private guard(actor:AuthUser,input:unknown){
    if(!this.acl||actor.status!=='active'||!id.safeParse(actor.id).success)throw forbidden();
    const p=scope.safeParse(input);if(!p.success)throw bad('invalid_internal_repair_scope');
    return {acl:this.acl,s:p.data};
  }
  private rows(q:Queryable,s:InternalRepairScope){
    return q.query<Row>(`select sequence,event_id,actor_id,at_ms,payload from fleet_internal_repair_events
      where organization_id=$1 and vehicle_id=$2 and repair_id=$3 order by sequence limit 1001`,[s.organizationId,s.vehicleId,s.repairId]);
  }
  async read(actor:AuthUser,input:unknown){
    const {acl,s}=this.guard(actor,input);
    return this.db.tx(async q=>{
      await q.query('set transaction isolation level repeatable read read only');
      await acl.read(q,actor,s);
      const rows=await this.rows(q,s);if(!rows.length)throw notFound();
      const events=decodeFleetInternalRepairEvents(rows);
      return {scope:s,repair:project(s,events,this.clock()),events};
    });
  }
  async list(actor:AuthUser,input:unknown){
    if(!this.acl?.listVehicle||actor.status!=='active'||!id.safeParse(actor.id).success)throw forbidden();
    const p=z.object({organizationId:id,vehicleId:id,after:id.nullable().default(null)}).strict().safeParse(input);
    if(!p.success)throw bad('invalid_internal_repair_list');
    const {after,...s}=p.data,acl=this.acl;
    return this.db.tx(async q=>{
      await q.query('set transaction isolation level repeatable read read only');
      await acl.listVehicle!(q,actor,s);
      const keys=await q.query<{repair_id:string}>(`select repair_id from fleet_internal_repairs
        where organization_id=$1 and vehicle_id=$2 and ($3::uuid is null or repair_id>$3::uuid)
        order by repair_id limit 21`,[s.organizationId,s.vehicleId,after]);
      const page=keys.slice(0,20),now=this.clock(),items=[];let previous=after;
      for(const row of page){
        if(!id.safeParse(row.repair_id).success||(previous!==null&&row.repair_id<=previous))throw conflict('invalid_internal_repair_scope');
        previous=row.repair_id;
        const k={...s,repairId:row.repair_id};
        await acl.read(q,actor,k);
        const r=project(k,decodeFleetInternalRepairEvents(await this.rows(q,k)),now);
        items.push({scope:k,recordType:r.recordType,state:r.state,version:r.version,description:r.description,
          plannedEndMs:r.plannedEndMs,startedAtMs:r.startedAtMs,confirmedAtMs:r.confirmedAtMs,lastEventAtMs:r.lastEventAtMs,
          overdue:r.overdue,defectCount:r.defectIds.length,roadworthinessAssessed:false});
      }
      return {scope:s,after,items,nextAfter:keys.length>20?page[page.length-1].repair_id:null};
    });
  }
  async append(actor:AuthUser,input:unknown,raw:unknown){
    const {acl,s}=this.guard(actor,input),p=command.safeParse(raw);
    if(!p.success)throw bad('invalid_internal_repair_command');
    const c=p.data,params=[s.organizationId,s.vehicleId,s.repairId];
    return this.db.tx(async q=>{
      await lockFleetDemandMutation(q,s.organizationId);
      await acl.read(q,actor,s);
      const exists=await q.one('select repair_id from fleet_internal_repairs where organization_id=$1 and vehicle_id=$2 and repair_id=$3 for update',params);
      if(!exists&&!(c.expectedVersion===0&&c.action.kind==='opened'))throw notFound();
      const rows=exists?await this.rows(q,s):[],events=decodeFleetInternalRepairEvents(rows),now=this.clock();
      if(exists&&!rows.length)throw conflict('invalid_internal_repair_history');
      const previous=events.length?project(s,events,now):null;
      // The write grant also covers retries. It may inspect the original
      // event for an already confirmed operation, never infer authority.
      await acl.write(q,actor,s,c.action,previous);
      const old=rows.find(r=>r.event_id===c.eventId);
      if(old){
        if(old.actor_id!==actor.id.toLowerCase()||old.sequence!==c.expectedVersion+1||
          JSON.stringify(action.parse(old.payload))!==JSON.stringify(c.action))throw conflict('internal_repair_event_reused');
        return {scope:s,repair:previous!,events,eventId:c.eventId,replayed:true};
      }
      if(events.length!==c.expectedVersion)throw conflict('internal_repair_version_changed');
      const next:InternalRepairEvent={...c.action,id:c.eventId,actorId:actor.id.toLowerCase(),atMs:now};
      const all=[...events,next],repair=project(s,all,now);
      if(c.action.kind==='reported')await verifyInternalRepairMaterials(q,s,c.action.report,now,repair.defectIds);
      if(c.action.kind==='confirmed'){
        const r=repair.report!;
        await verifyInternalRepairMaterials(q,s,r,now,repair.defectIds);
        await attributeConfirmedLabor(q,s,r);
        for(const m of [...r.materials].sort((a,b)=>a.skuId.localeCompare(b.skuId)||a.issueId.localeCompare(b.issueId))){
          if(!await q.one(`insert into fleet_internal_repair_material_links(organization_id,sku_id,issue_id,vehicle_id,repair_id,line_id,quantity)
            values($1,$2,$3,$4,$5,$6,$7) on conflict do nothing returning issue_id`,
            [s.organizationId,m.skuId,m.issueId,s.vehicleId,s.repairId,m.lineId,m.quantity]))
            throw conflict('repair_material_already_attributed');
        }
      }
      if(!exists)await q.query('insert into fleet_internal_repairs(organization_id,vehicle_id,repair_id) values($1,$2,$3)',params);
      await q.query(`insert into fleet_internal_repair_events(organization_id,vehicle_id,repair_id,sequence,event_id,actor_id,at_ms,payload)
        values($1,$2,$3,$4,$5,$6,$7,$8::jsonb)`,[...params,all.length,c.eventId,next.actorId,now,JSON.stringify(c.action)]);
      return {scope:s,repair,events:all,eventId:c.eventId,replayed:false};
    });
  }
}
