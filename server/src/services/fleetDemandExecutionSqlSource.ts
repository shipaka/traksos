import type {Queryable} from '../db/index.ts';
import {bad,conflict,forbidden,notFound,type AuthUser} from '../http/router.ts';
import type {DemandExecutionInput,DemandScope} from '../domain/fleetDemandExecution.ts';
import type {FleetDemandExecutionSource} from './fleetDemandExecutionReport.ts';
import type {DemandMutationSource} from './fleetDemandMutationGate.ts';
import {sheetContent} from './fleetInspectionSheet.ts';
import {decodeFleetStockEvents,type StockStoredEvent} from './fleetOwnStockStore.ts';
import {decodeFleetProcurementEvents,type ProcurementStoredEvent} from './fleetProcurementStore.ts';
import {projectFleetOwnStock} from '../domain/fleetOwnStock.ts';
import {projectFleetProcurement} from '../domain/fleetProcurement.ts';
type Ref={vehicle_id:string;sheet_id:string;sheet_version:number;sku_id:string;demand_ref:string};
type Revision={revision:number;state:string;content:unknown;recorded_at_ms:string|number};
type Match={line_id:string;article_key:string};
type PurchaseRow=ProcurementStoredEvent&{request_id:string};
const uuid=(x:unknown):x is string=>typeof x==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(x);
const key=(x:string)=>x.trim().replace(/\s+/g,' ').toLocaleUpperCase('ru-RU');
const invalid=():never=>{throw conflict('invalid_demand_sql_snapshot');};
// No default permissions. Check current membership and aggregate visibility
// before lookup; then validate exact vehicle and demand. Continuity must
// establish outstanding need across prior revisions AND other sheets for
// the same repair, including resolved defects, transferred obligations and
// overlapping work. Missing verification is false, never inferred from version 1.
export interface FleetDemandSqlAuthorization{
  readOrganization(q:Queryable,actor:AuthUser,organizationId:string):Promise<void>;
  readDemand(q:Queryable,actor:AuthUser,s:DemandScope):Promise<void>;
  verifyContinuity(q:Queryable,actor:AuthUser,s:DemandScope,defectIds:readonly string[]):Promise<boolean>;
}
export class FleetDemandExecutionSqlSource implements FleetDemandExecutionSource,DemandMutationSource{
  constructor(private readonly acl?:FleetDemandSqlAuthorization,private readonly clock:()=>number=Date.now){}
  private async purchases(q:Queryable,org:string,ref:string,now:number){
    const keys=await q.query<{request_id:string}>('select request_id from fleet_procurement_requests where organization_id=$1 order by request_id limit 1001',[org]);
    if(keys.length>1000)return null;
    const streams=new Map<string,ProcurementStoredEvent[]>();
    for(const k of keys){if(!uuid(k.request_id)||streams.has(k.request_id))invalid();streams.set(k.request_id,[]);}
    // Scan complete bounded histories, not just receipt rows or the last
    // JSON event; otherwise submitted/approved commitments may disappear.
    const rows=await q.query<PurchaseRow>(`select request_id,sequence,event_id,actor_id,at_ms,payload from fleet_procurement_events
      where organization_id=$1 order by request_id,sequence limit 100001`,[org]);
    if(rows.length>100000)return null;
    for(const r of rows){const stream=streams.get(r.request_id);if(!stream)invalid();stream!.push(r);}
    try{return keys.map(k=>projectFleetProcurement({organizationId:org,requestId:k.request_id},
      decodeFleetProcurementEvents(streams.get(k.request_id)!),now)).filter(p=>p.lines.some(l=>l.demandRef===ref));}
    catch{throw conflict('invalid_demand_purchase_history');}
  }
  async read(q:Queryable,actor:AuthUser,s:DemandScope){
    const snapshot=await this.readByRef(q,actor,s.organizationId,s.skuId,s.demandRef);
    if(Object.entries(s).some(([k,v])=>snapshot.scope[k as keyof DemandScope]!==v))throw forbidden();
    return snapshot;
  }
  async readByRef(q:Queryable,actor:AuthUser,organizationId:string,skuId:string,demandRef:string):Promise<DemandExecutionInput>{
    const acl=this.acl;
    if(!acl||actor.status!=='active'||!uuid(actor.id))throw forbidden();
    if(![organizationId,skuId,demandRef].every(uuid))throw bad('invalid_demand_reference');
    await acl.readOrganization(q,actor,organizationId);
    const ref=await q.one<Ref>(`select vehicle_id,sheet_id,sheet_version,sku_id,demand_ref
      from fleet_sheet_demand_refs where organization_id=$1 and sku_id=$2 and demand_ref=$3`,[organizationId,skuId,demandRef]);
    if(!ref)throw notFound();
    if(ref.sku_id!==skuId||ref.demand_ref!==demandRef||!uuid(ref.vehicle_id)||!uuid(ref.sheet_id)||
      !Number.isInteger(ref.sheet_version)||ref.sheet_version<1||ref.sheet_version>100)invalid();
    const s:DemandScope={organizationId,vehicleId:ref.vehicle_id,sheetId:ref.sheet_id,version:ref.sheet_version,skuId,demandRef};
    await acl.readDemand(q,actor,s);
    const now=this.clock();if(!Number.isSafeInteger(now)||now<0)invalid();
    const params=[organizationId,s.vehicleId,s.sheetId,s.version];
    const revision=await q.one<Revision>(`select revision,state,content,recorded_at_ms from fleet_inspection_sheet_revisions
      where organization_id=$1 and vehicle_id=$2 and sheet_id=$3 and revision=$4`,params);
    const latest=await q.one<{revision:number;state:string}>(`select revision,state from fleet_inspection_sheet_revisions
      where organization_id=$1 and vehicle_id=$2 and sheet_id=$3 order by revision desc limit 1`,params.slice(0,3));
    if(!revision||revision.revision!==s.version||revision.state!=='confirmed'||!latest||
      !Number.isInteger(latest.revision)||latest.revision<s.version||latest.revision>100||
      !['confirmed','draft'].includes(latest.state)||!Number.isSafeInteger(Number(revision.recorded_at_ms))||
      Number(revision.recorded_at_ms)<0||Number(revision.recorded_at_ms)>now)throw conflict('invalid_demand_sheet_revision');
    const content=sheetContent.safeParse(revision.content);if(!content.success)throw conflict('inspection_history_invalid');
    const matches=await q.query<Match>(`select m.line_id,c.article_key from fleet_sheet_part_matches m
      join fleet_own_catalog c on c.organization_id=m.organization_id and c.sku_id=m.sku_id
      join shop_catalog_entries r on r.id=c.reference_id
      where m.organization_id=$1 and m.vehicle_id=$2 and m.sheet_id=$3 and m.sheet_version=$4
        and m.sku_id=$5 and m.demand_ref=$6 and r.reviewed and r.brand=c.brand and r.article=c.article and r.name=c.name
      order by m.line_id limit 101`,[...params,skuId,demandRef]);
    // Do not count only the still-valid subset: a changed reference invalidates
    // coverage for the whole demand. Check raw binding count as well.
    const raw=await q.query<{line_id:string}>(`select line_id from fleet_sheet_part_matches
      where organization_id=$1 and vehicle_id=$2 and sheet_id=$3 and sheet_version=$4 and sku_id=$5 and demand_ref=$6
      order by line_id limit 101`,[...params,skuId,demandRef]);
    if(!matches.length||matches.length>100||raw.length!==matches.length||
      raw.some((r,i)=>r.line_id!==matches[i].line_id)||new Set(raw.map(r=>r.line_id)).size!==raw.length)
      throw conflict('demand_catalog_binding_unavailable');
    let required=0;const defects=new Set<string>();
    for(const m of matches){
      const p=content.data.parts.find(p=>p.lineId===m.line_id);
      if(!p||p.compatibility.status!=='verified'||!p.partNumber||key(p.partNumber)!==m.article_key)
        throw conflict('invalid_demand_catalog_binding');
      required+=p.quantity;defects.add(p.defectId);
    }
    const rows=await q.query<StockStoredEvent>(`select sequence,event_id,actor_id,at_ms,payload from fleet_own_stock_events
      where organization_id=$1 and sku_id=$2 order by sequence limit 10001`,[organizationId,skuId]);
    let stock:DemandExecutionInput['stock']=null;
    if(rows.length<=10000){
      try{stock=projectFleetOwnStock({organizationId,skuId},decodeFleetStockEvents(rows),now);}
      catch{throw conflict('invalid_demand_stock_history');}
    }
    const procurements=await this.purchases(q,organizationId,demandRef,now);
    const predecessorReconciled=await acl.verifyContinuity(q,actor,s,[...defects].sort());
    if(typeof predecessorReconciled!=='boolean')invalid();
    return {scope:s,required,current:latest.revision===s.version&&latest.state==='confirmed',stock,procurements,predecessorReconciled};
  }
}
