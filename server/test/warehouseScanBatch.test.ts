import test from 'node:test';
import assert from 'node:assert/strict';
import { planWarehouseScanBatch as plan } from '../src/domain/warehouseScanBatch.ts';
import type { WarehouseLine } from '../src/domain/warehouseScanConfirmation.ts';

const gtin = '09506000134352';
const lines: WarehouseLine[] = ['a', 'b'].map(lineRef => ({
  lineRef, revision: '1', quantity: 2, mode: 'serial', supplierArticle: 'P',
  verifiedMapping: { supplierArticle: 'P', gtin14: gtin }
}));
const scan = (lineRef: string, ...ids: string[]) => ({
  lineRef, revision: '1', confirmed: true, physicalQuantity: 2,
  labels: ids.map(id => '(01)' + gtin + '(21)' + id)
});
const a = scan('a', 'X1', 'x2');
const b = scan('b', 'X3', 'x4');
function firstReceipt() {
  const result = plan(lines, [], [a]);
  assert.ok(result.ok);
  return result.pending;
}

test('same article on separate lines, reordered retry plus new line', () => {
  const previous = firstReceipt();
  const result = plan(lines, previous, [b, scan('a', 'x2', 'X1')]);
  assert.ok(result.ok);
  assert.deepEqual(result.replayed, ['a']);
  assert.deepEqual(result.pending.map(r => r.lineRef), ['b']);
  assert.deepEqual(previous, firstReceipt());
  assert.deepEqual(plan(lines, previous, [a]), { ok: true, replayed: ['a'], pending: [] });
});
test('serial collision within batch or with previous intake rejects entire plan', () => {
  const clash = scan('b', 'x1', 'X4');
  const failure = { ok: false, reason: 'duplicate_serial', lineRef: 'b' };
  assert.deepEqual(plan(lines, [], [a, clash]), failure);
  assert.deepEqual(plan(lines, firstReceipt(), [clash]), failure);
});
test('changed case, serial or revision cannot overwrite an accepted line', () => {
  const failure = { ok: false, reason: 'receipt_conflict', lineRef: 'a' };
  for (const id of ['x1', 'X9'])
    assert.deepEqual(plan(lines, firstReceipt(), [scan('a', id, 'x2')]), failure);
  assert.deepEqual(plan(lines, firstReceipt().map(r => ({ ...r, revision: '0' })), [a]), failure);
});
test('unknown, repeated and missing lines fail closed', () => {
  assert.deepEqual(plan(lines, [], []), { ok: false, reason: 'invalid_batch' });
  assert.deepEqual(plan(lines, [], [scan('c', '1', '2')]), { ok: false, reason: 'invalid_line' });
  assert.deepEqual(plan(lines, [], [a, a]), { ok: false, reason: 'duplicate_line', lineRef: 'a' });
  assert.deepEqual(plan([...lines, ...lines], [], [a]), { ok: false, reason: 'duplicate_line' });
});
test('failed confirmation on second line returns no partial intake', () => {
  assert.deepEqual(plan(lines, [], [a, { ...b, confirmed: false }]),
    { ok: false, reason: 'confirmation_required', lineRef: 'b' });
});
test('lot can span lines but a retry cannot switch lots', () => {
  const lots = lines.map(line => ({ ...line, mode: 'lot' as const }));
  const label = (lineRef: string, lot: string) => ({ ...scan(lineRef), labels: ['(01)' + gtin + '(10)' + lot] });
  const result = plan(lots, [], [label('a', 'L'), label('b', 'L')]);
  assert.ok(result.ok);
  assert.equal(result.pending.length, 2);
  assert.deepEqual(plan(lots, result.pending, [label('a', 'M')]),
    { ok: false, reason: 'receipt_conflict', lineRef: 'a' });
});

test('corrupt server receipts do not permit partial intake or replay', () => {
  const clean = firstReceipt()[0];
  const invalid = [
    null, {...clean, trace:null}, {...clean, quantity:3},
    {...clean, trace:{...clean.trace, gtin:'00000000000000'}},
    {...clean, trace:{...clean.trace, serials:[null, 'x2']}},
    {...clean, trace:{...clean.trace, serials:[, "x2"]}},
    {...clean, trace:{...clean.trace, serials:[], lot:null}},
    {...clean, trace:{...clean.trace, serials:['x1','X1']}}
  ];
  for (const receipt of invalid.slice(0,-1))
    assert.deepEqual(plan(lines,[receipt as typeof clean],[b]), {ok:false, reason:'receipt_conflict'});
  assert.deepEqual(plan(lines,[invalid.at(-1) as typeof clean],[b]), {ok:false, reason:'duplicate_serial'});
});
