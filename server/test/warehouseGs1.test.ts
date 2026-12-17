import test from 'node:test';
import assert from 'node:assert/strict';
import { parseWarehouseGs1 } from '../src/domain/warehouseGs1.ts';

const gtin = '09506000134352';
const expected = { gtin, lot: 'BATCH-01', serial: '0007' };

test('preserves leading zeros and parses human-readable AI fields', () => {
  assert.deepEqual(parseWarehouseGs1(`(01)${gtin}(10)BATCH-01(21)0007`),
    { ok: true, format: 'hri', value: expected });
});
test('accepts supported AIM prefixes and explicit ASCII group separator', () => {
  for (const prefix of [']C1', ']d2']) {
    assert.deepEqual(parseWarehouseGs1(`${prefix}01${gtin}10BATCH-01\x1d210007`),
      { ok: true, format: 'scanner', value: expected });
  }
});
test('does not guess fields inside variable-length data', () => {
  assert.deepEqual(parseWarehouseGs1(`]C101${gtin}10BATCH210007`),
    { ok: true, format: 'scanner', value: { gtin, lot: 'BATCH210007', serial: null } });
  assert.deepEqual(parseWarehouseGs1(`(21)0007(01)${gtin}`),
    { ok: true, format: 'hri', value: { gtin, lot: null, serial: '0007' } });
});
test('rejects bad checksums and requires a GTIN', () => {
  assert.deepEqual(parseWarehouseGs1('(01)09506000134353'), { ok: false, reason: 'invalid_gtin' });
  assert.deepEqual(parseWarehouseGs1('(10)LOT'), { ok: false, reason: 'missing_gtin' });
  assert.deepEqual(parseWarehouseGs1('(01)123'), { ok: false, reason: 'invalid_gtin' });
});
test('rejects duplicate and unsupported elements rather than dropping them', () => {
  assert.deepEqual(parseWarehouseGs1(`(01)${gtin}(10)A(10)B`), { ok: false, reason: 'duplicate_ai' });
  assert.deepEqual(parseWarehouseGs1(`(01)${gtin}(17)271231`), { ok: false, reason: 'unsupported_ai' });
  assert.deepEqual(parseWarehouseGs1(`]C101${gtin}17271231`), { ok: false, reason: 'unsupported_ai' });
});
test('rejects malformed, empty, overlong, unmarked or non-subset inputs', () => {
  for (const value of [null, 123, '', '0123456789012', `01${gtin}`, `]C001${gtin}`,
    `(01)${gtin}(10)`, `(01)${gtin}(21)${'A'.repeat(21)}`, `(01)${gtin}(10)ABC DEF`,
    `]C101${gtin}10LOT\x1d`, `(01)${gtin}(10)A\n`, 'A'.repeat(129)]) {
    assert.equal(parseWarehouseGs1(value).ok, false);
  }
});

test('all-zero identifier is not a traceable product', () => {
  assert.deepEqual(parseWarehouseGs1('(01)00000000000000'),{ok:false,reason:'invalid_gtin'});
});
