import {validatePurchaseLines,type PurchaseLine} from './fleetProcurement.ts';
import type {planFleetPartsDemand} from './fleetPartsDemand.ts';
type Plan=ReturnType<typeof planFleetPartsDemand>;
export type DraftSource={organizationId:string;vehicleId:string;sheetId:string;version:number;plan:Plan};
// A canonical demand ID must be resolved from the exact confirmed sheet
// revision and aggregated SKU by the server, not minted from an article or
// fabricated on the client. This is a draft preview, not persisted demand.
export type VerifiedDemandRef={skuId:string;demandRef:string;maxQuantity:number};
export type DraftSelection={skuId:string;lineId:string;quantity:number;unitPriceKopecks:number};
const uuid=(x:unknown):x is string=>typeof x==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(x);
const positive=(x:number)=>Number.isSafeInteger(x)&&x>0;
const fail=():never=>{throw Error('invalid_procurement_draft_selection');};
export function buildFleetProcurementDraft(source:DraftSource,refs:readonly VerifiedDemandRef[],selected:readonly DraftSelection[],reason:string){
  if(!uuid(source.organizationId)||!uuid(source.vehicleId)||!uuid(source.sheetId)||!positive(source.version)||source.version>100||
    !reason.trim()||reason.trim().length>2000||selected.length<1||selected.length>100||refs.length>100)fail();
  const bySku=new Map<string,VerifiedDemandRef>(),demandIds=new Set<string>();
  for(const r of refs){
    const item=source.plan.items.find(i=>i.skuId===r.skuId);
    if(!uuid(r.skuId)||!uuid(r.demandRef)||!positive(r.maxQuantity)||bySku.has(r.skuId)||demandIds.has(r.demandRef)||
      !item||item.status!=='shortfall'||item.shortfall===null||r.maxQuantity>item.shortfall)fail();
    bySku.set(r.skuId,r);demandIds.add(r.demandRef);
  }
  const lines:PurchaseLine[]=selected.map(s=>{
    const ref=bySku.get(s.skuId);
    if(!ref||!uuid(s.lineId)||!positive(s.quantity)||s.quantity>ref.maxQuantity||!positive(s.unitPriceKopecks))return fail();
    return {lineId:s.lineId,skuId:s.skuId,quantity:s.quantity,unitPriceKopecks:s.unitPriceKopecks,demandRef:ref.demandRef};
  });
  const totalKopecks=validatePurchaseLines(lines);
  return {organizationId:source.organizationId,source:{vehicleId:source.vehicleId,sheetId:source.sheetId,version:source.version},
    action:{kind:'drafted' as const,lines,reason:reason.trim()},totalKopecks,
    unresolvedLineCount:source.plan.unmatched.length,unknownStockCount:source.plan.items.filter(i=>i.status==='inventory_unknown').length,
    purchaseCreated:false as const,reservationCreated:false as const,supplierOrderCreated:false as const};
}
