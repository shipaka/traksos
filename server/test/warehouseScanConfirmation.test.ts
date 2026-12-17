import test from 'node:test';
import assert from 'node:assert/strict';
import { confirmWarehouseScan, type WarehouseLine, type WarehouseConfirmation } from '../src/domain/warehouseScanConfirmation.ts';

const gtin = '09506000134352';
const line: WarehouseLine = { lineRef: 'order:line:1', revision: 'v2', supplierArticle: 'SKU-01', quantity: 2, mode: 'serial', verifiedMapping: { supplierArticle: 'SKU-01', gtin14: gtin } };
const label = (serial: string, lot = 'LOT-01') => `(01)${gtin}(10)${lot}(21)${serial}`;
const confirmation: WarehouseConfirmation = { lineRef: line.lineRef, revision: line.revision, physicalQuantity: 2, confirmed: true, labels: [label('0001'), label('0002')] };
const fail = (reason: string) => ({ ok: false, reason });

test('two explicitly counted serial units generate a deterministic proposal without mutations', () => {
  const expected = { ok: true, trace: { gtin, lot: 'LOT-01', serials: ['0001', '0002'] } };
  assert.deepEqual(confirmWarehouseScan(line, confirmation), expected);
  assert.deepEqual(confirmWarehouseScan(line, confirmation), expected);
  assert.equal(confirmation.labels.length, 2);
});
test('unknown and mismatched supplier mappings are not silently accepted', () => {
  assert.deepEqual(confirmWarehouseScan({ ...line, verifiedMapping: null }, confirmation), fail('mapping_missing'));
  assert.deepEqual(confirmWarehouseScan({ ...line, verifiedMapping: { supplierArticle: 'OTHER', gtin14: gtin } }, confirmation), fail('mapping_missing'));
  assert.deepEqual(confirmWarehouseScan({ ...line, verifiedMapping: { supplierArticle: line.supplierArticle, gtin14: '09506000134353' } }, confirmation), fail('mapping_missing'));
  assert.deepEqual(confirmWarehouseScan({ ...line, verifiedMapping: { supplierArticle: line.supplierArticle, gtin14: '04006381333931' } }, confirmation), fail('wrong_gtin'));
  assert.deepEqual(confirmWarehouseScan({ ...line, verifiedMapping: { supplierArticle: line.supplierArticle, gtin14: '00000000000000' } }, confirmation), fail('mapping_missing'));
});
test('stale line identity, unconfirmed and mismatched quantities fail closed', () => {
  assert.deepEqual(confirmWarehouseScan(line, { ...confirmation, revision: 'v1' }), fail('stale_confirmation'));
  assert.deepEqual(confirmWarehouseScan(line, { ...confirmation, lineRef: 'other' }), fail('stale_confirmation'));
  assert.deepEqual(confirmWarehouseScan(line, { ...confirmation, confirmed: false }), fail('confirmation_required'));
  assert.deepEqual(confirmWarehouseScan(line, { ...confirmation, physicalQuantity: 1 }), fail('quantity_mismatch'));
  assert.deepEqual(confirmWarehouseScan(line, { ...confirmation, labels: [label('0001')] }), fail('label_count'));
});
test('repeated serial, mixed batch, missing serial and damaged barcode are rejected', () => {
  assert.deepEqual(confirmWarehouseScan(line, { ...confirmation, labels: [label('0001'), label('0001')] }), fail('duplicate_serial'));
  assert.deepEqual(confirmWarehouseScan(line, { ...confirmation, labels: [label('0001'), label('0002', 'LOT-02')] }), fail('mixed_lots'));
  assert.deepEqual(confirmWarehouseScan(line, { ...confirmation, labels: [`(01)${gtin}(10)LOT-01`, label('0002')] }), fail('missing_serial'));
  assert.deepEqual(confirmWarehouseScan(line, { ...confirmation, labels: ['broken', label('0002')] }), fail('invalid_label'));
});
test('lot mode requires one lot label and independent physical quantity confirmation', () => {
  const bulk = { ...line, mode: 'lot' as const };
  assert.deepEqual(confirmWarehouseScan(bulk, { ...confirmation, labels: [`(01)${gtin}(10)LOT-01`] }), { ok: true, trace: { gtin, lot: 'LOT-01', serials: [] } });
  assert.deepEqual(confirmWarehouseScan(bulk, { ...confirmation, labels: [`(01)${gtin}`] }), fail('missing_lot'));
  assert.deepEqual(confirmWarehouseScan(bulk, { ...confirmation, labels: [label('0001')] }), fail('unexpected_serial'));
  assert.deepEqual(confirmWarehouseScan(bulk, confirmation), fail('label_count'));
});
test('serial text is not rewritten and incomplete scanner output does not invent a serial', () => {
  assert.deepEqual(confirmWarehouseScan(line, { ...confirmation, labels: [`]C101${gtin}10LOT-01210001`, label('0002')] }), fail('missing_serial'));
  assert.deepEqual(confirmWarehouseScan(line, { ...confirmation, labels: [label('a-01'), label('A-01')] }), fail('duplicate_serial'));
  assert.deepEqual(confirmWarehouseScan(line, { ...confirmation, labels: [label('a-01'), label('B-01')] }), { ok: true, trace: { gtin, lot: 'LOT-01', serials: ['a-01', 'B-01'] } });
});

test('malformed scan body is refused without throwing', () => {
  for (const unsafe of [null, undefined, [], false, 'scanner input']) {
    const r = confirmWarehouseScan(line, unsafe);
    assert.deepEqual(r, { ok: false, reason: 'confirmation_required' });
  }
});
