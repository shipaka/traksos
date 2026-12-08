import test from 'node:test';
import assert from 'node:assert/strict';
import { validatePartsRecommendation, validatePartsRecommendationReview } from '../src/domain/orderPartsRecommendation.js';

const uuid = (n: number) => '10000000-0000-4000-8000-' + String(n).padStart(12, '0');
const context = { orderId: uuid(1), allowedVehicleIds: [uuid(2), uuid(3)] };
const fixture = () => ({
  id: uuid(4), orderId: uuid(1), revision: 2, rows: [
    { id: uuid(5), vehicleId: uuid(2), name: '  Фильтр  ', article: ' F123 ', quantity: 2, purpose: 'Замена' },
    { id: uuid(6), vehicleId: uuid(3), name: 'Датчик', quantity: 1, purpose: 'Диагностика' },
  ],
});
const decisions = () => ({
  proposalId: uuid(4), revision: 2, rows: [
    { id: uuid(5), decision: 'accept' }, { id: uuid(6), decision: 'reject' },
  ],
});

test('recommendation preserves distinct tractor and trailer and optional article', () => {
  const value = validatePartsRecommendation(fixture(), context);
  assert.equal(value.rows[0].name, 'Фильтр');
  assert.equal(value.rows[0].article, 'F123');
  assert.equal(value.rows[1].vehicleId, uuid(3));
  assert.equal(value.rows[1].article, undefined);
});
test('wrong order, unlinked vehicle and duplicate row fail closed', () => {
  const p = fixture();
  assert.throws(() => validatePartsRecommendation({...p, orderId: uuid(99)}, context), /wrong_order/);
  assert.throws(() => validatePartsRecommendation(p, {...context, allowedVehicleIds: [uuid(2)]}), /wrong_vehicle/);
  assert.throws(() => validatePartsRecommendation({...p, rows: [p.rows[0], p.rows[0]]}, context), /duplicate_row/);
});
test('reject invalid quantity, empty names, hidden price and procurement status', () => {
  const p = fixture();
  for (const change of [{quantity: 0}, {quantity: 1.5}, {quantity: 10001}, {name: ' '}, {priceKopecks: 100}, {installed: true}, {inStock: true}, {fitmentConfirmed: true}]) {
    assert.throws(() => validatePartsRecommendation({...p, rows: [{...p.rows[0], ...change}]}, context));
  }
  assert.throws(() => validatePartsRecommendation({...p, rows: []}, context));
});
test('explicit accept and reject only authorize recommendation review', () => {
  const p = validatePartsRecommendation(fixture(), context);
  const result = validatePartsRecommendationReview(decisions(), p);
  assert.deepEqual(result, decisions());
  assert.equal(Object.hasOwn(result, 'price'), false);
  assert.throws(() => validatePartsRecommendationReview({...decisions(), purchase: true}, p));
});
test('stale revision or other proposal cannot authorize current rows', () => {
  const p = validatePartsRecommendation(fixture(), context);
  assert.throws(() => validatePartsRecommendationReview({...decisions(), revision: 1}, p), /stale_recommendation/);
  assert.throws(() => validatePartsRecommendationReview({...decisions(), proposalId: uuid(99)}, p), /stale_recommendation/);
});
test('missing, duplicate, unknown and nonexplicit decisions are rejected', () => {
  const p = validatePartsRecommendation(fixture(), context);
  const d = decisions();
  assert.throws(() => validatePartsRecommendationReview({...d, rows: d.rows.slice(0,1)}, p), /missing_row_decision/);
  assert.throws(() => validatePartsRecommendationReview({...d, rows: [d.rows[0], d.rows[0]]}, p), /unknown_or_duplicate_row/);
  assert.throws(() => validatePartsRecommendationReview({...d, rows: [{id: uuid(99), decision: 'accept'}, d.rows[1]]}, p), /unknown_or_duplicate_row/);
  assert.throws(() => validatePartsRecommendationReview({...d, rows: [{id: uuid(5)}, d.rows[1]]}, p));
});
