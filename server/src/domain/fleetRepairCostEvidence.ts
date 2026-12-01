import { z } from 'zod';
import { compareFleetRepairCosts, type ComparisonInput } from './fleetRepairCostComparison.ts';

const id = z.string().min(1).max(160).refine(v => v.trim() === v);
const uuid = z.string().uuid().refine(v => v === v.toLowerCase());
const ms = z.number().int().safe().nonnegative();
const money = z.string().regex(/^(0|[1-9][0-9]{0,29})$/);
const coverage = z.enum(['complete','partial','unavailable']);
const kind = z.enum(['labor','materials','downtime','other']);
const mode = z.enum(['internal','external']);
const cost = z.object({ coverage, lineIds: z.array(id).max(200) }).strict();
const repair = z.object({
  organizationId: uuid, vehicleId: uuid, repairId: id, mode, workScopeId: id, vehicleClassId: id,
  finishedAtMs: ms, confirmationAtMs: ms,
  costs: z.object({labor:cost,materials:cost,downtime:cost,other:cost}).strict()
}).strict();
const line = z.object({
  canonicalLineId:id, organizationId:uuid, vehicleId:uuid, repairId:id, mode, kind,
  currency:z.literal('RUB'), netKopecks:money, reconciledAtMs:ms
}).strict();
const snapshot = z.object({
  coverage:z.object({internal:coverage,external:coverage}).strict(),
  repairs:z.array(repair).max(5000), lines:z.array(line).max(100000)
}).strict();
export type RepairCostContext = Omit<ComparisonInput,'repairs'|'coverage'> & {
  allowedVehicleIds: readonly string[];
};
const kinds = ['labor','materials','downtime','other'] as const;
const invalid = (): never => {throw Error('invalid_reconciled_repair_cost_snapshot');};

// Financial lines are the full reconciled net allocation for exactly one
// repair/category. The upstream canonical source must consolidate refunds and
// cross-register aliases, not treat postings or quoted amounts as total costs.
export function projectReconciledRepairCosts(context: RepairCostContext, raw: unknown) {
  const p = snapshot.safeParse(raw);
  if (!p.success) return invalid();
  const allowed = new Set(context.allowedVehicleIds);
  if (allowed.size !== context.allowedVehicleIds.length || allowed.size > 5000 ||
      [...allowed].some(v=>!uuid.safeParse(v).success)) return invalid();
  const financial = new Map<string,z.infer<typeof line>>();
  for (const l of p.data.lines) {
    if (financial.has(l.canonicalLineId) || l.organizationId !== context.organizationId ||
        !allowed.has(l.vehicleId) || l.reconciledAtMs > context.asOfMs) return invalid();
    financial.set(l.canonicalLineId,l);
  }
  const used = new Set<string>();
  const repairs: ComparisonInput['repairs'] = p.data.repairs.map(r=>{
    if (!allowed.has(r.vehicleId) || r.organizationId !== context.organizationId) return invalid();
    const read = (k: typeof kinds[number])=>{
      const c=r.costs[k];
      const allocations=c.lineIds.map(key=>{
        const l=financial.get(key);
        if (!l || used.has(key) || l.organizationId!==r.organizationId || l.vehicleId!==r.vehicleId ||
            l.repairId!==r.repairId || l.mode!==r.mode || l.kind!==k) return invalid();
        used.add(key);
        return {canonicalLineId:key,kopecks:l.netKopecks};
      });
      return {coverage:c.coverage,allocations};
    };
    return {...r,costs:{labor:read('labor'),materials:read('materials'),downtime:read('downtime'),other:read('other')}};
  });
  // Unassigned lines indicate a broken source scope or an incomplete join.
  if (used.size !== financial.size) return invalid();
  return compareFleetRepairCosts({organizationId:context.organizationId,workScopeId:context.workScopeId,
    vehicleClassId:context.vehicleClassId,period:context.period,asOfMs:context.asOfMs,
    minimumSample:context.minimumSample,coverage:p.data.coverage,repairs});
}
