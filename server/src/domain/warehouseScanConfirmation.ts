import { parseWarehouseGs1 } from './warehouseGs1.ts';

// Call only with a fresh server-authorized line and independently verified
// supplier mapping. This pure function performs no ACL or database checks.
export type WarehouseLine = {
  lineRef: string; revision: string; supplierArticle: string; quantity: number;
  mode: 'lot' | 'serial';
  verifiedMapping: { supplierArticle: string; gtin14: string } | null;
};
export type WarehouseConfirmation = {
  lineRef: string; revision: string; physicalQuantity: number;
  confirmed: boolean; labels: readonly string[];
};
type Reason = 'invalid_line' | 'mapping_missing' | 'stale_confirmation' |
  'confirmation_required' | 'quantity_mismatch' | 'label_count' | 'invalid_label' |
  'wrong_gtin' | 'missing_lot' | 'missing_serial' | 'mixed_lots' | 'duplicate_serial' | 'unexpected_serial';
export type WarehouseScanDecision = { ok: false; reason: Reason } | {
  ok: true; trace: { gtin: string; lot: string | null; serials: string[] };
};
const reject = (reason: Reason): WarehouseScanDecision => ({ ok: false, reason });

/** A proposal for the existing trace store, never proof of physical receipt.
 * One lot label plus explicit counted quantity, or one serial per unit.
 * No case folding, implicit quantities, retries, dispatch or money effects.
 */
export function confirmWarehouseScan(line: WarehouseLine, input: unknown): WarehouseScanDecision {
  if (!line || typeof line !== 'object' || !line.lineRef || !line.revision || !line.supplierArticle ||
      !Number.isSafeInteger(line.quantity) || line.quantity < 1 ||
      line.quantity > 10000 || !['lot', 'serial'].includes(line.mode)) return reject('invalid_line');
  const mapping = line.verifiedMapping;
  if (!mapping || mapping.supplierArticle !== line.supplierArticle ||
      typeof mapping.gtin14 !== 'string' || mapping.gtin14.length !== 14 ||
      /[^0-9]/.test(mapping.gtin14) || /^0+$/.test(mapping.gtin14) ||
      !parseWarehouseGs1(`(01)${mapping.gtin14}`).ok)
    return reject('mapping_missing');
  if (!input || typeof input !== 'object' || Array.isArray(input)) return reject('confirmation_required');
  const scan = input as Partial<WarehouseConfirmation>;
  if (scan.lineRef !== line.lineRef || scan.revision !== line.revision) return reject('stale_confirmation');
  if (scan.confirmed !== true) return reject('confirmation_required');
  if (scan.physicalQuantity !== line.quantity) return reject('quantity_mismatch');
  const count = line.mode === 'lot' ? 1 : line.quantity;
  if (!Array.isArray(scan.labels) || count > 100 || scan.labels.length !== count) return reject('label_count');
  const serials = new Set<string>();
  const legacySerialKeys = new Set<string>();
  let lot: string | null = null;
  for (let i = 0; i < count; i++) {
    const parsed = parseWarehouseGs1(scan.labels[i]);
    if (!parsed.ok) return reject('invalid_label');
    const value = parsed.value;
    if (value.gtin !== mapping.gtin14) return reject('wrong_gtin');
    if (i === 0) lot = value.lot;
    else if (value.lot !== lot) return reject('mixed_lots');
    if (line.mode === 'lot') {
      if (!value.lot) return reject('missing_lot');
      if (value.serial !== null) return reject('unexpected_serial');
    } else {
      if (!value.serial) return reject('missing_serial');
      // Historical trace storage uppercases serials; reject collisions
      // rather than silently conflating two different printed identifiers.
      const legacyKey = value.serial.toUpperCase();
      if (legacySerialKeys.has(legacyKey)) return reject('duplicate_serial');
      legacySerialKeys.add(legacyKey);
      serials.add(value.serial);
    }
  }
  return { ok: true, trace: { gtin: mapping.gtin14, lot, serials: [...serials] } };
}
