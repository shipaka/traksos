import type {Queryable} from '../db/index.ts';
import {conflict,type AuthUser} from '../http/router.ts';
import {projectFleetInternalRepair,type InternalRepairScope} from '../domain/fleetInternalRepair.ts';
import {projectFleetOwnStock,type StockEvent} from '../domain/fleetOwnStock.ts';
import {decodeFleetInternalRepairEvents} from './fleetInternalRepairStore.ts';
import {decodeFleetStockEvents,type StockStoredEvent} from './fleetOwnStockStore.ts';
import {assertIssueAttribution} from './fleetRepairMaterialEvidence.ts';

type RepairRow=Parameters<typeof decodeFleetInternalRepairEvents>[0][number];
type Link={organization_id:string;vehicle_id:string;repair_id:string;sku_id:string;issue_id:string;line_id:string;quantity:number};
export type HistoricalMaterialGrant=(q:Queryable,actor:AuthUser,scope:Readonly<InternalRepairScope>)=>Promise<void>;
// Internal synchronous observer only, after verified physical attribution.
export type VerifiedMaterialStockObserver=(skuId:string,events:readonly StockEvent[],
  materials:readonly {lineId:string;skuId:string;issueId:string;quantity:number}[],confirmedAtMs:number)=>void;
const fail=():never=>{throw conflict('confirmed_material_evidence_inconsistent');};
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const validId=(v:unknown):v is string=>typeof v==='string'&&v.length===36&&uuid.test(v);
const key=(sku:string,issue:string)=>JSON.stringify([sku,issue]);

// Internal source only: caller must supply a primary PostgreSQL repeatable-read
// read-only transaction and independent historical scope authorization.
// Never infer financial authority from a mechanic/stock role.
export async function readConfirmedRepairMaterials(q:Queryable,actor:AuthUser,input:InternalRepairScope,
  asOfMs:number,authorize:HistoricalMaterialGrant,observe?:VerifiedMaterialStockObserver){
  if(!input||![input.organizationId,input.vehicleId,input.repairId].every(validId)||
    actor.status!=='active'||!Number.isSafeInteger(asOfMs)||asOfMs<0||typeof authorize!=='function')return fail();
  const s=Object.freeze({organizationId:input.organizationId,vehicleId:input.vehicleId,repairId:input.repairId});
  await authorize(q,actor,s);
  const params=[s.organizationId,s.vehicleId,s.repairId];
  const rows=await q.query<RepairRow>(`select sequence,event_id,actor_id,at_ms,payload from fleet_internal_repair_events
    where organization_id=$1 and vehicle_id=$2 and repair_id=$3 order by sequence limit 1001`,params);
  if(!rows.length)return fail();
  const repair=projectFleetInternalRepair(s,decodeFleetInternalRepairEvents(rows),asOfMs);
  if(repair.state!=='confirmed'||repair.confirmedAtMs===null||!repair.report)return fail();
  const report=repair.report,confirmedAtMs=repair.confirmedAtMs;
  const links=await q.query<Link>(`select organization_id,vehicle_id,repair_id,sku_id,issue_id,line_id,quantity
    from fleet_internal_repair_material_links where organization_id=$1 and vehicle_id=$2 and repair_id=$3
    order by sku_id,issue_id limit 201`,params);
  if(links.length!==report.materials.length||links.length>200)return fail();
  const byKey=new Map<string,Link>();
  for(const l of links){
    if(!l||l.organization_id!==s.organizationId||l.vehicle_id!==s.vehicleId||l.repair_id!==s.repairId||
      !validId(l.sku_id)||!validId(l.issue_id)||!validId(l.line_id)||
      !Number.isSafeInteger(l.quantity)||l.quantity<1||byKey.has(key(l.sku_id,l.issue_id)))return fail();
    byKey.set(key(l.sku_id,l.issue_id),l);
  }
  const lines:{lineId:string;skuId:string;issueId:string;quantity:number}[]=[];
  for(const skuId of [...new Set(report.materials.map(m=>m.skuId))].sort()){
    const raw=await q.query<StockStoredEvent>(`select sequence,event_id,actor_id,at_ms,payload from fleet_own_stock_events
      where organization_id=$1 and sku_id=$2 order by sequence limit 10001`,[s.organizationId,skuId]);
    const events=decodeFleetStockEvents(raw);
    const stock=projectFleetOwnStock({organizationId:s.organizationId,skuId},events,asOfMs);
    for(const m of report.materials.filter(m=>m.skuId===skuId)){
      const l=byKey.get(key(skuId,m.issueId));
      if(!l||l.line_id!==m.lineId||l.quantity!==m.quantity||
        events.some(e=>e.kind==='returned'&&e.issueId===m.issueId&&e.atMs>confirmedAtMs))return fail();
      // Reuse the canonical physical attribution rule; do not re-evaluate
      // the historical report against a newer inspection sheet revision.
      assertIssueAttribution(s,report,m,stock,events);
      lines.push({lineId:m.lineId,skuId:m.skuId,issueId:m.issueId,quantity:m.quantity});
    }
    if(observe)observe(skuId,events,report.materials.filter(m=>m.skuId===skuId),confirmedAtMs);
  }
  await authorize(q,actor,s);
  return {scope:s,repairVersion:repair.version,confirmedAtMs,lines,valuation:'not_calculated' as const,
    financialCoverage:'unavailable' as const,roadworthinessAssessed:false as const};
}
