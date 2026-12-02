// Pure workshop estimate revision rules. Amounts are integer kopecks.
 // No fee calculation, payment, persistence or authorization in this module.
export type RepairAmounts = Readonly<{
  work: number; parts: number; workDiscount: number; partsDiscount: number;
}>;
export type RepairTotals = Readonly<{ work: number; parts: number; total: number }>;
export type RepairRevision = Readonly<{
  orderId: string; version: number; status: 'draft' | 'sent' | 'accepted' | 'rejected' | 'withdrawn' | 'superseded';
  amounts: RepairAmounts;
}>;

export function repairTotals(amounts: RepairAmounts): RepairTotals {
  const { work, parts, workDiscount, partsDiscount } = amounts;
  for (const n of [work, parts, workDiscount, partsDiscount]) {
    if (!Number.isSafeInteger(n) || n < 0) throw new RangeError('Invalid repair amount');
  }
  if (workDiscount > work || partsDiscount > parts) throw new RangeError('Discount exceeds category');
  const netWork = work - workDiscount;
  const netParts = parts - partsDiscount;
  const total = netWork + netParts;
  if (!Number.isSafeInteger(total)) throw new RangeError('Invalid repair total');
  return { work: netWork, parts: netParts, total };
}

function validateRevision(revision: RepairRevision): RepairTotals {
  if (!revision.orderId || !Number.isSafeInteger(revision.version) || revision.version < 1)
    throw new RangeError('Invalid repair revision identity');
  return repairTotals(revision.amounts);
}

export function compareRepairRevision(current: RepairRevision, previous: RepairRevision | null, lastAccepted: RepairRevision | null) {
  const totals = validateRevision(current);
  const delta = (other: RepairRevision | null): RepairTotals | null => {
    if (!other) return null;
    if (other.orderId !== current.orderId || other.version >= current.version)
      throw new RangeError('Invalid comparison revision');
    const base = validateRevision(other);
    return { work: totals.work - base.work, parts: totals.parts - base.parts, total: totals.total - base.total };
  };
  if (lastAccepted && lastAccepted.status !== 'accepted') throw new RangeError('Comparison requires accepted revision');
  if (previous && lastAccepted && lastAccepted.version > previous.version)
    throw new RangeError('Accepted revision is newer than previous revision');
  return { totals, previousDelta: delta(previous), acceptedDelta: delta(lastAccepted) };
}

/** Must be called on a server-loaded current row under the eventual transaction lock.
 * The caller must independently enforce actor authorization, persistence and audit.
 * No prior consent or identical amount substitutes for a current version decision.
 */
export function canDecideRepairRevision(current: RepairRevision, orderId: string, version: number): boolean {
  validateRevision(current);
  return current.status === 'sent' && current.orderId === orderId && current.version === version;
}
