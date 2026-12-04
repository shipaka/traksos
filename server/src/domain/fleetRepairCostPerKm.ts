// P11-06: pure report calculation. Caller MUST authorize and scope all inputs
// to the same fleet, vehicle ownership interval and canonical accounting source.
export interface ReportPeriod {
  from: string; // canonical UTC ISO timestamp, inclusive
  to: string;   // canonical UTC ISO timestamp, exclusive for expenses
}
export interface OdometerBoundary {
  at: string;
  km: number;
  continuityId: string; // verified uninterrupted odometer history
  confirmed: boolean;
}
export interface RepairAllocation {
  id: string; // unique canonical allocation, not an invoice number
  at: string; // accounting attribution time, not import time
  kopecks: number; // signed net confirmed expense; refunds/corrections negative
  confirmed: boolean;
}
export interface VehicleRepairSlice {
  vehicleId: string;
  start: OdometerBoundary | null;
  end: OdometerBoundary | null;
  expensesComplete: boolean; // canonical source attests coverage of the whole period
  allocations: readonly RepairAllocation[];
}
export type Exclusion =
  | 'missing_odometer' | 'unconfirmed_odometer' | 'boundary_mismatch'
  | 'invalid_odometer' | 'odometer_discontinuity' | 'nonpositive_distance'
  | 'incomplete_expenses' | 'unconfirmed_expenses' | 'invalid_expense'
  | 'duplicate_allocation' | 'negative_net_expense';

function timestamp(value: string): number | null {
  if (typeof value !== 'string') return null;
  const n = Date.parse(value);
  return Number.isFinite(n) && new Date(n).toISOString() === value ? n : null;
}
function natural(n: number): boolean {
  return Number.isSafeInteger(n) && n >= 0;
}
function identifier(s: string): boolean {
  return typeof s === 'string' && s.length > 0 && s.trim() === s;
}
function safe(n: bigint): number {
  if (n > BigInt(Number.MAX_SAFE_INTEGER) || n < BigInt(Number.MIN_SAFE_INTEGER)) {
    throw new RangeError('report exceeds safe integer range');
  }
  return Number(n);
}
// Round once to the nearest kopeck, half up. Never average per-vehicle rates.
function rate(cost: bigint, km: bigint): number {
  return safe((cost * 1000n * 2n + km) / (km * 2n));
}

export function fleetRepairCostPerKm(period: ReportPeriod, slices: readonly VehicleRepairSlice[]) {
  const from = timestamp(period.from), to = timestamp(period.to);
  if (from === null || to === null || from >= to) throw new RangeError('invalid report period');
  const vehicles = new Set<string>();
  const allocationCounts = new Map<string, number>();
  for (const slice of slices) {
    if (!identifier(slice.vehicleId) || vehicles.has(slice.vehicleId)) {
      throw new RangeError('invalid or duplicate vehicle id');
    }
    vehicles.add(slice.vehicleId);
    for (const a of slice.allocations) {
      allocationCounts.set(a.id, (allocationCounts.get(a.id) ?? 0) + 1);
    }
  }
  let includedCost = 0n, includedKm = 0n, includedCount = 0;
  const rows = slices.map(slice => {
    const reasons = new Set<Exclusion>();
    let km: number | null = null;
    const { start, end } = slice;
    if (!start || !end) reasons.add('missing_odometer');
    else {
      if (start.confirmed !== true || end.confirmed !== true) reasons.add('unconfirmed_odometer');
      if (start.at !== period.from || end.at !== period.to) reasons.add('boundary_mismatch');
      if (!natural(start.km) || !natural(end.km)) reasons.add('invalid_odometer');
      if (!identifier(start.continuityId) || start.continuityId !== end.continuityId) {
        reasons.add('odometer_discontinuity');
      }
      if (natural(start.km) && natural(end.km) && end.km <= start.km) reasons.add('nonpositive_distance');
      if (reasons.size === 0) km = end.km - start.km;
    }
    if (slice.expensesComplete !== true) reasons.add('incomplete_expenses');
    let subtotal = 0n;
    let expenseValid = slice.expensesComplete === true;
    for (const a of slice.allocations) {
      const at = timestamp(a.at);
      if (!identifier(a.id) || at === null || at < from || at >= to || !Number.isSafeInteger(a.kopecks)) {
        reasons.add('invalid_expense');
        expenseValid = false;
      }
      if (a.confirmed !== true) {
        reasons.add('unconfirmed_expenses');
        expenseValid = false;
      }
      if ((allocationCounts.get(a.id) ?? 0) > 1) {
        reasons.add('duplicate_allocation');
        expenseValid = false;
      }
      if (Number.isSafeInteger(a.kopecks)) subtotal += BigInt(a.kopecks);
    }
    if (expenseValid && subtotal < 0n) {
      reasons.add('negative_net_expense');
      expenseValid = false;
    }
    const repairCostKopecks = expenseValid ? safe(subtotal) : null;
    const included = reasons.size === 0 && km !== null && repairCostKopecks !== null;
    let kopecksPer1000Km: number | null = null;
    if (included && km !== null) {
      kopecksPer1000Km = rate(subtotal, BigInt(km));
      includedCost += subtotal;
      includedKm += BigInt(km);
      includedCount++;
    }
    return { vehicleId: slice.vehicleId, distanceKm: km, repairCostKopecks, kopecksPer1000Km, included, reasons: [...reasons] };
  });
  return {
    period: { ...period }, currency: 'RUB' as const, rows,
    fleet: {
      selectedCount: slices.length, includedCount, excludedCount: slices.length - includedCount,
      complete: slices.length > 0 && includedCount === slices.length,
      includedCostKopecks: safe(includedCost), includedDistanceKm: safe(includedKm),
      kopecksPer1000Km: includedKm === 0n ? null : rate(includedCost, includedKm),
    },
  };
}
