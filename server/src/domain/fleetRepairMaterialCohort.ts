import {z} from 'zod';
import {projectReconciledMaterialValuation} from './fleetRepairMaterialValuation.ts';
const uuid=z.string().uuid().refine(v=>v===v.toLowerCase());
const id=z.string().min(1).max(160).refine(v=>v===v.trim());
const ms=z.number().int().safe().nonnegative();
const money=z.string().regex(/^(0|[1-9][0-9]{0,29})$/);
const coverage=z.enum(['complete','partial','unavailable']);
const mode=z.enum(['internal','external']);
const kind=z.enum(['labor','materials','downtime','other']);
const cost=z.object({coverage,lineIds:z.array(id).max(200)}).strict();
const scope=z.object({organizationId:uuid,vehicleId:uuid,repairId:uuid}).strict();
const repair=z.object({organizationId:uuid,vehicleId:uuid,repairId:id,mode,workScopeId:id,vehicleClassId:id,
  finishedAtMs:ms,confirmationAtMs:ms,costs:z.object({labor:cost,materials:cost,downtime:cost,other:cost}).strict()}).strict();
const line=z.object({canonicalLineId:id,organizationId:uuid,vehicleId:uuid,repairId:id,mode,kind,
  currency:z.literal('RUB'),netKopecks:money,reconciledAtMs:ms}).strict();
const snapshot=z.object({coverage:z.object({internal:coverage,external:coverage}).strict(),
  repairs:z.array(repair).max(5000),lines:z.array(line).max(100000)}).strict();
const context=z.object({organizationId:uuid,workScopeId:id,vehicleClassId:id,
  period:z.object({fromMs:ms,toMs:ms}).strict(),asOfMs:ms,allowedVehicleIds:z.array(uuid).max(5000),
  sourceRevision:id,policyRevision:id}).strict();
const batch=z.array(z.object({repairVersion:z.number().int().min(1).max(1000),
  physical:z.unknown(),financial:z.unknown()}).strict()).max(100);
const physicalIdentity=z.object({scope,confirmedAtMs:ms,lines:z.array(z.object({skuId:uuid,issueId:uuid})).max(200)});
const financeIdentity=z.object({lines:z.array(z.object({canonicalLineId:id})).max(200)});
const invalid=():never=>{throw Error('invalid_material_cohort_evidence');};
const repairKey=(r:{mode:string;repairId:string})=>JSON.stringify([r.mode,r.repairId]);
const kinds=['labor','materials','downtime','other'] as const;

// Both sources and the grant must originate in ONE independently authorized
// cohort snapshot. Do not assemble separate per-repair P responses.
export function reconcileMaterialCohort(granted:unknown,baseRaw:unknown,batchRaw:unknown){
  const c=context.safeParse(granted),b=snapshot.safeParse(baseRaw),p=batch.safeParse(batchRaw);
  if(!c.success||!b.success||!p.success)return invalid();
  const g=c.data,base=b.data,allowed=new Set(g.allowedVehicleIds);
  if(allowed.size!==g.allowedVehicleIds.length||g.period.fromMs>=g.period.toMs||g.period.toMs>g.asOfMs)return invalid();
  const repairs=new Map<string,z.infer<typeof repair>>(),financial=new Map<string,z.infer<typeof line>>();
  for(const l of base.lines){
    if(financial.has(l.canonicalLineId)||l.organizationId!==g.organizationId||
      !allowed.has(l.vehicleId)||l.reconciledAtMs>g.asOfMs)return invalid();
    financial.set(l.canonicalLineId,l);
  }
  const used=new Set<string>();
  for(const r of base.repairs){
    const k=repairKey(r);
    if(repairs.has(k)||r.organizationId!==g.organizationId||!allowed.has(r.vehicleId)||
      r.workScopeId!==g.workScopeId||r.vehicleClassId!==g.vehicleClassId||
      r.finishedAtMs<g.period.fromMs||r.finishedAtMs>=g.period.toMs||
      r.confirmationAtMs<r.finishedAtMs||r.confirmationAtMs>g.asOfMs||
      base.coverage[r.mode]==='unavailable')return invalid();
    if(r.mode==='internal'&&(r.costs.materials.coverage!=='unavailable'||r.costs.materials.lineIds.length))return invalid();
    for(const kind of kinds){
      const cost=r.costs[kind];
      if(cost.coverage==='unavailable'&&cost.lineIds.length)return invalid();
      for(const id of cost.lineIds){
        const l=financial.get(id);
        if(!l||used.has(id)||l.vehicleId!==r.vehicleId||l.repairId!==r.repairId||l.mode!==r.mode||l.kind!==kind)return invalid();
        used.add(id);
      }
    }
    repairs.set(k,r);
  }
  if(used.size!==financial.size)return invalid();
  const seenRepairs=new Set<string>(),seenIssues=new Set<string>(),seenAllocations=new Set(financial.keys());
  for(const entry of p.data){
    const physical=physicalIdentity.safeParse(entry.physical),finance=financeIdentity.safeParse(entry.financial);
    if(!physical.success||!finance.success)return invalid();
    const s=physical.data.scope,k=repairKey({mode:'internal',repairId:s.repairId}),r=repairs.get(k);
    if(!r||seenRepairs.has(k)||s.organizationId!==g.organizationId||s.vehicleId!==r.vehicleId||
      physical.data.confirmedAtMs!==r.confirmationAtMs)return invalid();
    const result=projectReconciledMaterialValuation({scope:s,repairVersion:entry.repairVersion,
      asOfMs:g.asOfMs,sourceRevision:g.sourceRevision,policyRevision:g.policyRevision},entry.physical,entry.financial);
    for(const l of physical.data.lines){
      const issue=JSON.stringify([l.skuId,l.issueId]);
      if(seenIssues.has(issue))return invalid();seenIssues.add(issue);
    }
    // Even partial/withheld financial lines must not reuse another allocation.
    for(const l of finance.data.lines){
      if(seenAllocations.has(l.canonicalLineId))return invalid();seenAllocations.add(l.canonicalLineId);
      if(seenAllocations.size>100000)return invalid();
    }
    seenRepairs.add(k);
    repairs.set(k,{...r,costs:{...r.costs,materials:result.cost}});
    for(const l of result.lines)financial.set(l.canonicalLineId,l);
  }
  // Missing material evidence remains unavailable, never complete zero.
  // Existing cohort coverage is independent of material cost coverage.
  return {coverage:base.coverage,repairs:[...repairs.values()],lines:[...financial.values()]};
}
