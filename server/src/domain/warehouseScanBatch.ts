import { confirmWarehouseScan, type WarehouseConfirmation, type WarehouseLine,
  type WarehouseScanDecision } from './warehouseScanConfirmation.ts';

type Trace = Extract<WarehouseScanDecision, { ok: true }>['trace'];
export type WarehouseReceipt = Pick<WarehouseLine, 'lineRef' | 'revision' | 'quantity'> & { trace: Trace };
type Failure = Extract<WarehouseScanDecision, { ok: false }>['reason'] |
  'duplicate_line' | 'receipt_conflict' | 'invalid_batch';
type Result = { ok: false; reason: Failure; lineRef?: string } |
  { ok: true; pending: WarehouseReceipt[]; replayed: string[] };

function identical(a: WarehouseReceipt, b: WarehouseReceipt) {
  const prior = new Set(a.trace.serials);
  return a.revision === b.revision && a.quantity === b.quantity &&
    a.trace.gtin === b.trace.gtin && a.trace.lot === b.trace.lot &&
    prior.size === a.trace.serials.length && prior.size === b.trace.serials.length &&
    b.trace.serials.every(serial => prior.has(serial));
}

// The caller must lock and load authorized lines and all relevant receipts
// (including other lines for these GTINs) in the same transaction as the write.
// This only plans whole-line intake. Never use a client-supplied receipt list.
export function planWarehouseScanBatch(lines: readonly WarehouseLine[],
  receipts: readonly WarehouseReceipt[], scans: readonly WarehouseConfirmation[]): Result {
  if (!Array.isArray(scans) || !scans.length || scans.length > lines.length)
    return { ok: false, reason: 'invalid_batch' };
  const authorized = new Map(lines.map(line => [line.lineRef, line]));
  if (authorized.size !== lines.length) return { ok: false, reason: 'duplicate_line' };
  const existing = new Map<string, WarehouseReceipt>();
  const occupied = new Set<string>();
  function reserve(trace: Trace) {
    for (const serial of trace.serials) {
      const key = JSON.stringify([trace.gtin, serial.toUpperCase()]);
      if (occupied.has(key)) return false;
      occupied.add(key);
    }
    return true;
  }
  for (const receipt of receipts) {
    if (existing.has(receipt.lineRef)) return { ok: false, reason: 'receipt_conflict' };
    if (!reserve(receipt.trace)) return { ok: false, reason: 'duplicate_serial' };
    existing.set(receipt.lineRef, receipt);
  }
  const seen = new Set<string>();
  const pending: WarehouseReceipt[] = [];
  const replayed: string[] = [];
  for (const scan of scans) {
    const line = authorized.get(scan?.lineRef);
    if (!line) return { ok: false, reason: 'invalid_line' };
    const { lineRef, revision, quantity } = line;
    if (seen.has(lineRef)) return { ok: false, reason: 'duplicate_line', lineRef };
    seen.add(lineRef);
    const result = confirmWarehouseScan(line, scan);
    if (!result.ok) return { ...result, lineRef };
    const receipt = { lineRef, revision, quantity, trace: result.trace };
    const previous = existing.get(lineRef);
    if (previous) {
      if (!identical(previous, receipt)) return { ok: false, reason: 'receipt_conflict', lineRef };
      replayed.push(lineRef);
    } else {
      if (!reserve(receipt.trace)) return { ok: false, reason: 'duplicate_serial', lineRef };
      pending.push(receipt);
    }
  }
  return { ok: true, pending, replayed };
}
