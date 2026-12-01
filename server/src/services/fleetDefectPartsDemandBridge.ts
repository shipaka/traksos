import { z } from 'zod';
import type { Queryable } from '../db/index.ts';
import { forbidden, conflict } from '../http/router.ts';
import type { DefectPartLine } from '../domain/fleetDefectPartsProjection.ts';
import type { DefectPartsReadPolicy } from './fleetDefectPartsRead.ts';

type Scope=Parameters<DefectPartsReadPolicy['reviews']>[1];
const uuid=z.string().uuid().refine(v=>v===v.toLowerCase());
const id=z.string().regex(/^[A-Za-z0-9_-]{1,100}$/);
const token=z.string().regex(/^[A-Za-z0-9_-]{1,160}$/);
const qty=z.number().int().min(1).max(1000);
const amount=z.number().int().safe().nonnegative();
const link=z.object({
  sourceLineId:id,sourceDefectId:id,sourceCatalogPartId:id,
  canonicalLineId:uuid,canonicalDefectId:uuid,article:z.string().trim().min(1).max(160),quantity:qty,
}).strict();
const group=z.object({
  skuId:uuid,demandRef:uuid,required:z.number().int().min(1).max(100000),
  // Full set from the existing verified sheet/SKU binding, not a subset.
  links:z.array(link).min(1).max(100),
  complete:z.boolean(),
  status:z.enum(['stale_revision','predecessor_unreconciled','unknown','overcommitted','covered','planned','shortfall']),
  remaining:amount.nullable(),suggestedStock:amount.nullable(),additionalShortfall:amount.nullable(),
}).strict();
const snapshot=z.object({
  organizationId:uuid,ownerId:uuid,vehicleId:uuid,sourceSheetId:uuid,
  sourceRevision:z.number().int().min(1).max(10000),
  canonicalSheetId:uuid,canonicalVersion:z.number().int().min(1).max(100),
  bindingVersion:token,planVersion:token,
  // Source must verify both latest confirmed revisions and complete shared
  // organization plan, including existing reservations and procurement.
  current:z.boolean(),complete:z.boolean(),groups:z.array(group).max(100),
}).strict();
type Snapshot=z.output<typeof snapshot>;
type Projection=Readonly<{sheetId:string;revision:number;lines:readonly DefectPartLine[]}>;

export interface DefectPartsDemandPolicy {
  // Caller holds the canonical #345 transaction locks (organization first).
  // Explicit read/planning and scoped disclosure authorization incl. session.
  authorize(q:Queryable,s:Scope):Promise<boolean>;
  // Reuse A/B/C, including exact revision and evidence revalidation in this
  // transaction; never accept an HTTP projection or a cached old result.
  readProjection(q:Queryable,s:Scope):Promise<Projection>;
  // Resolve only approved immutable P9-04 <-> canonical inspection
  // mappings. Read existing fleet_sheet_demand_refs and shared plan; no new
  // reference, catalog match, allocation or write. Null means unavailable.
  readCanonical(q:Queryable,s:Scope):Promise<unknown>;
}

const blocked=new Set(['stale_revision','predecessor_unreconciled','unknown','overcommitted']);
function validate(s:Scope,p:Projection,raw:unknown){
  if(p.sheetId!==s.sheetId||p.revision!==s.revision||p.lines.length>200)
    throw conflict('defect_projection_changed');
  const byLine=new Map(p.lines.map(l=>[l.lineId,l]));
  if(byLine.size!==p.lines.length)throw conflict('defect_projection_invalid');
  if(raw===null)return {state:'unavailable' as const,groups:[],unlinkedLineIds:p.lines.map(l=>l.lineId)};
  const b:Snapshot=snapshot.parse(raw);
  if(b.organizationId!==s.organizationId||b.ownerId!==s.ownerId||b.vehicleId!==s.vehicleId||
     b.sourceSheetId!==s.sheetId||b.sourceRevision!==s.revision)throw forbidden();
  if(!b.current)throw conflict('canonical_demand_stale');
  const seen=new Set<string>(),canonicalLines=new Set<string>(),skus=new Set<string>(),refs=new Set<string>();
  const groups=b.groups.map(g=>{
    if(skus.has(g.skuId)||refs.has(g.demandRef))throw conflict('duplicate_demand_group');
    skus.add(g.skuId);refs.add(g.demandRef);
    let required=0;
    for(const l of g.links){
      const chosen=byLine.get(l.sourceLineId);
      if(!chosen||chosen.state!=='confirmed_for_planning'||seen.has(l.sourceLineId)||
        canonicalLines.has(l.canonicalLineId)||chosen.defectId!==l.sourceDefectId||
        chosen.catalogPartId!==l.sourceCatalogPartId||chosen.article!==l.article||
        chosen.quantity!==l.quantity)throw conflict('demand_binding_mismatch');
      seen.add(l.sourceLineId);canonicalLines.add(l.canonicalLineId);required+=l.quantity;
    }
    if(required!==g.required)throw conflict('demand_group_incomplete');
    const known=b.complete&&g.complete&&!blocked.has(g.status)&&
      g.remaining!==null&&g.suggestedStock!==null&&g.additionalShortfall!==null;
    if(known&&(g.remaining!>g.required||g.suggestedStock!+g.additionalShortfall!>g.remaining!))
      throw conflict('invalid_demand_plan');
    return {skuId:g.skuId,demandRef:g.demandRef,required:g.required,
      sourceLineIds:g.links.map(l=>l.sourceLineId),
      status:known?g.status:'unknown',
      remaining:known?g.remaining:null,suggestedStock:known?g.suggestedStock:null,
      additionalShortfall:known?g.additionalShortfall:null};
  });
  const unlinkedLineIds=p.lines.filter(l=>!seen.has(l.lineId)).map(l=>l.lineId);
  return {state:b.complete&&unlinkedLineIds.length===0&&groups.every(g=>g.status!=='unknown')
    ?'linked' as const:'partial' as const,groups,unlinkedLineIds};
}

export class FleetDefectPartsDemandBridge {
  constructor(private readonly policy:DefectPartsDemandPolicy){}
  async read(q:Queryable,s:Scope){
    if(await this.policy.authorize(q,s)!==true)throw forbidden();
    const p=structuredClone(await this.policy.readProjection(q,s));
    const b=structuredClone(await this.policy.readCanonical(q,s));
    const result=validate(s,p,b);
    // Compare exact snapshots under the caller's locks. Versions must come
    // from canonical monotonic invalidators; equality alone is not locking.
    const p2=await this.policy.readProjection(q,s),b2=await this.policy.readCanonical(q,s);
    if(JSON.stringify(p)!==JSON.stringify(p2)||JSON.stringify(b)!==JSON.stringify(b2))
      throw conflict('demand_snapshot_changed');
    if(await this.policy.authorize(q,s)!==true)throw forbidden();
    return {sheetId:s.sheetId,revision:s.revision,...result,
      reservationCreated:false as const,purchaseCreated:false as const};
  }
}
