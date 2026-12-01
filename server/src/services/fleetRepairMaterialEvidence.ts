import type {Queryable} from '../db/index.ts';
import {conflict} from '../http/router.ts';
import type {InternalRepairScope,RepairReport,MaterialLine} from '../domain/fleetInternalRepair.ts';
import type {StockEvent,projectFleetOwnStock} from '../domain/fleetOwnStock.ts';
import {sheetContent} from './fleetInspectionSheet.ts';

type Stock=ReturnType<typeof projectFleetOwnStock>;
const fail=(code:string):never=>{throw conflict(code);};
const key=(x:string)=>x.trim().replace(/\s+/g,' ').toLocaleUpperCase('ru-RU');

// The caller owns the organization lock and both live ACL checks.
// Preserve the physical stock ledger as sole source of quantities.
export function assertIssueAttribution(s:InternalRepairScope,report:RepairReport,m:MaterialLine,
  stock:Stock,events:readonly StockEvent[]){
  if(stock.organizationId!==s.organizationId||stock.skuId!==m.skuId||!stock.initialized)
    return fail('repair_material_stock_unknown');
  const issue=stock.issues.find(i=>i.id===m.issueId);
  if(!issue||issue.vehicleId!==s.vehicleId||issue.quantity-issue.returned!==m.quantity||m.quantity<1)
    return fail('repair_material_issue_mismatch');
  const reservation=stock.reservations.find(r=>r.id===issue.reservationId);
  if(!reservation||reservation.vehicleId!==s.vehicleId||!reservation.demandRef)
    return fail('repair_material_reservation_missing');
  const issued=events.filter((e):e is Extract<StockEvent,{kind:'issued'}>=>e.kind==='issued'&&e.issueId===m.issueId);
  if(issued.length!==1||issued[0].reservationId!==reservation.id||
    issued[0].quantity!==issue.quantity||issued[0].atMs>report.finishedAtMs)
    return fail('repair_material_issue_time_mismatch');
  return reservation;
}

type Ref={vehicle_id:string;sheet_id:string;sheet_version:number;sku_id:string;demand_ref:string};
type Revision={revision:number;state:string;content:unknown};
type Match={line_id:string;article_key:string};
export async function verifyRepairMaterialDemand(q:Queryable,s:InternalRepairScope,skuId:string,
  demandRef:string,defectIds:readonly string[]){
  if(!defectIds.length||defectIds.length>100||new Set(defectIds).size!==defectIds.length)
    return fail('repair_material_defects_required');
  const ref=await q.one<Ref>(`select vehicle_id,sheet_id,sheet_version,sku_id,demand_ref
    from fleet_sheet_demand_refs where organization_id=$1 and sku_id=$2 and demand_ref=$3`,
    [s.organizationId,skuId,demandRef]);
  if(!ref||ref.vehicle_id!==s.vehicleId||ref.sku_id!==skuId||ref.demand_ref!==demandRef||
    !Number.isSafeInteger(ref.sheet_version)||ref.sheet_version<1||ref.sheet_version>100)
    return fail('repair_material_demand_mismatch');
  const params=[s.organizationId,s.vehicleId,ref.sheet_id];
  // Conservative initial policy: a superseded/draft revision requires
  // explicit reconciliation, not silent attribution to the latest revision.
  const sheet=await q.one<Revision>(`select revision,state,content from fleet_inspection_sheet_revisions
    where organization_id=$1 and vehicle_id=$2 and sheet_id=$3 order by revision desc limit 1`,params);
  if(!sheet||sheet.revision!==ref.sheet_version||sheet.state!=='confirmed')
    return fail('repair_material_demand_stale');
  const content=sheetContent.safeParse(sheet.content);
  if(!content.success)return fail('repair_material_sheet_invalid');
  const args=[...params,ref.sheet_version,skuId,demandRef];
  const raw=await q.query<{line_id:string}>(`select line_id from fleet_sheet_part_matches
    where organization_id=$1 and vehicle_id=$2 and sheet_id=$3 and sheet_version=$4
    and sku_id=$5 and demand_ref=$6 order by line_id limit 101`,args);
  const matches=await q.query<Match>(`select m.line_id,c.article_key from fleet_sheet_part_matches m
    join fleet_own_catalog c on c.organization_id=m.organization_id and c.sku_id=m.sku_id
    join shop_catalog_entries r on r.id=c.reference_id
    where m.organization_id=$1 and m.vehicle_id=$2 and m.sheet_id=$3 and m.sheet_version=$4
    and m.sku_id=$5 and m.demand_ref=$6 and r.reviewed and r.brand=c.brand and r.article=c.article and r.name=c.name
    order by m.line_id limit 101`,args);
  if(!raw.length||raw.length>100||raw.length!==matches.length||
    new Set(raw.map(x=>x.line_id)).size!==raw.length||raw.some((x,i)=>x.line_id!==matches[i].line_id))
    return fail('repair_material_catalog_binding_unavailable');
  const allowed=new Set(defectIds);
  for(const m of matches){
    const line=content.data.parts.find(p=>p.lineId===m.line_id);
    if(!line||line.compatibility.status!=='verified'||!line.partNumber||
      key(line.partNumber)!==m.article_key||!allowed.has(line.defectId))
      return fail('repair_material_demand_not_in_repair');
  }
  // The ref is aggregated by SKU across the sheet's matched defects.
  // All of those defects must be in this repair; no guess about allocation.
  return {demandRef,sheetId:ref.sheet_id,revision:ref.sheet_version};
}
