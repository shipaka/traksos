import { z } from 'zod';
import { fleetRepairCostPerKm, type ReportPeriod, type VehicleRepairSlice } from '../domain/fleetRepairCostPerKm.ts';

// Server-only adapter for the existing fleet financial report. No new ledger,
// source of odometer truth or HTTP-supplied evidence. The host report must
// establish authorization and read both sources in the same DB snapshot.
const uuid = z.string().uuid().refine(v => v === v.toLowerCase());
const key = z.string().min(1).max(160).refine(v => v === v.trim());
const instant = z.string().refine(v => {
  const ms = Date.parse(v);
  return Number.isFinite(ms) && new Date(ms).toISOString() === v;
});
const coverage = z.enum(['complete','partial','unavailable']);
const safeKm = z.number().int().safe().nonnegative();
export const repairMileageScopeSchema = z.object({
  payerId: uuid, period: z.object({from:instant,to:instant}).strict(), asOf: instant,
  vehicles: z.array(z.object({vehicleId:uuid,ownershipEpoch:key}).strict()).max(5000),
}).strict();
const boundary = z.object({
  at:instant, km:safeKm, continuityId:key, confirmedAt:instant,
}).strict();
// Observed posting registers are deliberately separate from canonical repair allocations.
// A null total means no matching posting, not zero spend. Do not combine registers.
const register = z.object({count:z.number().int().min(0).max(10000),
  grossKopecks:z.string().regex(/^(0|[1-9]\\d{0,29})$/).nullable(),
  refundKopecks:z.string().regex(/^(0|[1-9]\\d{0,29})$/).nullable(),
}).strict().refine(v=>v.count===0?v.grossKopecks===null&&v.refundKopecks===null:
  v.grossKopecks!==null&&v.refundKopecks!==null&&BigInt(v.grossKopecks)+BigInt(v.refundKopecks)>0n);
const postedRegisters = z.object({technicalOrders:register,workshop:register}).strict();
const vehicleEvidence = z.object({
  payerId:uuid, vehicleId:uuid, ownershipEpoch:key,
  from:instant, to:instant,
  distanceCoverage:coverage, expenseCoverage:coverage,
  start:boundary.nullable(), end:boundary.nullable(),
  posted:postedRegisters.optional(),
}).strict();
const allocation = z.object({
  canonicalLineId:key, payerId:uuid, vehicleId:uuid, ownershipEpoch:key,
  currency:z.literal('RUB'), purpose:z.literal('repair'),
  attributedAt:instant, reconciledAt:instant,
  netKopecks:z.string().regex(/^(0|-?[1-9]\d{0,15})$/),
}).strict();
const snapshot = z.object({
  vehicles:z.array(vehicleEvidence).max(5000),
  allocations:z.array(allocation).max(100000),
}).strict();
export type RepairMileageScope = z.infer<typeof repairMileageScopeSchema>;
export type RepairMileageSnapshot = z.infer<typeof snapshot>;
const invalid = (): never => { throw Error('invalid_repair_mileage_evidence'); };

function safeMoney(s: string): number {
  const n = BigInt(s);
  if (n > BigInt(Number.MAX_SAFE_INTEGER) || n < BigInt(Number.MIN_SAFE_INTEGER)) return invalid();
  return Number(n);
}

// The grant's ownershipEpoch must attest the payer's entitlement to the ENTIRE
// requested historical interval, not merely current vehicle.owner_id.
// A period with unknown/changed ownership must not be granted. A complete
// expense coverage assertion also requires the canonical source to reconcile
// internal/external repairs, refunds and aliases, not just posted payments.
// Complete distance requires verified uninterrupted odometer history.
// A missing vehicle evidence row means missing coverage, never zero cost.
export function projectFleetRepairMileage(granted: RepairMileageScope, raw: unknown) {
  const g = repairMileageScopeSchema.safeParse(granted), s = snapshot.safeParse(raw);
  if (!g.success || !s.success) return invalid();
  const {payerId,period,asOf,vehicles} = g.data;
  if (period.from >= period.to || period.to > asOf ||
      Date.parse(period.to)-Date.parse(period.from)>366*86400000) return invalid();
  const allowed = new Map(vehicles.map(v=>[v.vehicleId,v.ownershipEpoch]));
  if (allowed.size !== vehicles.length) return invalid();
  const records = new Map<string,z.infer<typeof vehicleEvidence>>();
  for (const v of s.data.vehicles) {
    if (v.payerId !== payerId || allowed.get(v.vehicleId) !== v.ownershipEpoch ||
        records.has(v.vehicleId) || v.from !== period.from || v.to !== period.to) return invalid();
    // Complete evidence may still be unusable (zero distance or odometer reset);
    // the domain calculation returns those explicit exclusion reasons.
    if (v.distanceCoverage === 'complete' && (!v.start || !v.end)) return invalid();
    for (const b of [v.start,v.end]) {
      if (b && (b.confirmedAt < b.at || b.confirmedAt > asOf ||
          b.at < period.from || b.at > period.to)) return invalid();
    }
    if (v.distanceCoverage === 'unavailable' && (v.start || v.end)) return invalid();
    // This adapter's observed-only mode cannot assert a complete repair ledger.
    if(v.posted&&v.expenseCoverage!=='partial')return invalid();
    records.set(v.vehicleId,v);
  }
  const lines = new Map<string,VehicleRepairSlice['allocations'][number][]>();
  const seen = new Set<string>();
  for (const a of s.data.allocations) {
    const v = records.get(a.vehicleId);
    if (a.payerId !== payerId || allowed.get(a.vehicleId) !== a.ownershipEpoch ||
        !v || v.expenseCoverage === 'unavailable' ||
        seen.has(a.canonicalLineId) ||
        a.attributedAt < period.from || a.attributedAt >= period.to ||
        a.reconciledAt < a.attributedAt || a.reconciledAt > asOf) return invalid();
    seen.add(a.canonicalLineId);
    const list = lines.get(a.vehicleId) ?? [];
    list.push({id:a.canonicalLineId,at:a.attributedAt,kopecks:safeMoney(a.netKopecks),confirmed:true});
    lines.set(a.vehicleId,list);
  }
  const slices: VehicleRepairSlice[] = vehicles.map(({vehicleId})=>{
    const v = records.get(vehicleId);
    const trusted = v?.distanceCoverage === 'complete';
    const start = trusted && v.start ? {at:v.start.at,km:v.start.km,continuityId:v.start.continuityId,confirmed:true} : null;
    const end = trusted && v.end ? {at:v.end.at,km:v.end.km,continuityId:v.end.continuityId,confirmed:true} : null;
    return {vehicleId,start,end,expensesComplete:v?.expenseCoverage === 'complete',allocations:lines.get(vehicleId) ?? []};
  });
  const hasPosted=[...records.values()].some(v=>v.posted!==undefined);
  if(hasPosted&&(records.size!==vehicles.length||[...records.values()].some(v=>!v.posted)||s.data.allocations.length))return invalid();
  const result = fleetRepairCostPerKm(period satisfies ReportPeriod,slices);
  // Only projected aggregate/vehicle results cross the service boundary. Never
  // serialize raw lines, evidence identities, payer or ownership epoch.
  return {...result,asOf,...(hasPosted?{postedObservations:{coverage:'partial' as const,bankVerified:false as const,
    combinedTotalKopecks:null,vehicles:vehicles.map(({vehicleId})=>({vehicleId,...records.get(vehicleId)!.posted!}))}}:{}),
    sourceCoverage:vehicles.map(({vehicleId})=>({
    vehicleId,
    distance:records.get(vehicleId)?.distanceCoverage ?? 'unavailable',
    expenses:records.get(vehicleId)?.expenseCoverage ?? 'unavailable',
  }))};
}
