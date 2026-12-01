import assert from 'node:assert/strict';
import test from 'node:test';
import { createDefectSheet, confirmDefectSheet, reviseDefectSheet } from '../src/domain/fleetDefectSheet.js';
import { projectDefectParts, type DefectPartReview, type DefectPartsScope } from '../src/domain/fleetDefectPartsProjection.js';

const now = '2026-12-01T10:00:00Z';
const access = { actorId: 'mechanic', ownerId: 'owner', vehicleId: 'vehicle', canEdit: true, canConfirm: true };
const observation = { observedAt: now, outcome: 'defects_recorded',
  defects: [{ id: 'd1', component: 'Тормозная система', description: 'Обнаружен дефект' }] };
const draft = createDefectSheet('sheet', observation, access, now);
const current = confirmDefectSheet(draft, 1, 'Подтверждён осмотр', access, now);
const scope: DefectPartsScope = { actorId: 'mechanic', ownerId: 'owner', vehicleId: 'vehicle',
  sheetId: 'sheet', revision: 2, canPlan: true };
const part = { lineId: 'line', defectId: 'd1', catalogPartId: 'sku', article: '001-A', quantity: 2 };
const proof: DefectPartReview = { ...part, ownerId: 'owner', vehicleId: 'vehicle', sheetId: 'sheet',
  revision: 2, compatibility: 'compatible', compatibilityEvidenceId: 'proof1',
  mechanicConfirmation: { actorId: 'mechanic', evidenceId: 'confirm1' } };

test('P12-04 selection retains article and canonical component without assuming compatibility', () => {
  const result = projectDefectParts(current, scope, [part], []);
  assert.deepEqual(result, { sheetId: 'sheet', revision: 2,
    lines: [{ ...part, component: 'Тормозная система', state: 'needs_compatibility' }] });
});
test('compatible part requires independent explicit mechanic confirmation', () => {
  assert.equal(projectDefectParts(current, scope, [part], [{ ...proof, mechanicConfirmation: null }]).lines[0].state,
    'needs_mechanic_confirmation');
  assert.equal(projectDefectParts(current, scope, [part], [proof]).lines[0].state, 'confirmed_for_planning');
});
test('incompatibility and unknown are not overridden by mechanic evidence', () => {
  assert.equal(projectDefectParts(current, scope, [part], [{ ...proof, compatibility: 'incompatible' }]).lines[0].state, 'incompatible');
  assert.equal(projectDefectParts(current, scope, [part], [{ ...proof, compatibility: 'unknown' }]).lines[0].state, 'needs_compatibility');
});
test('wrong owner, vehicle, sheet or absent planning grant fail closed', () => {
  for (const bad of [{ ownerId: 'other' }, { vehicleId: 'other' }, { sheetId: 'other' }])
    assert.throws(() => projectDefectParts(current, { ...scope, ...bad }, [part], []), /forbidden/);
  assert.throws(() => projectDefectParts(current, { ...scope, canPlan: false } as unknown as DefectPartsScope, [part], []));
});
test('stale revision or new unconfirmed amendment cannot reuse prior selection', () => {
  const revised = reviseDefectSheet(current, 2, observation, access, now);
  assert.throws(() => projectDefectParts(revised, scope, [part], [proof]), /revision_conflict/);
  assert.throws(() => projectDefectParts(revised, { ...scope, revision: 3 }, [part], []), /unconfirmed_sheet/);
});
test('wrong scope, revision, article, catalog item or quantity invalidates review', () => {
  for (const bad of [{ ownerId: 'other' }, { vehicleId: 'other' }, { revision: 1 }])
    assert.throws(() => projectDefectParts(current, scope, [part], [{ ...proof, ...bad }]), /review_scope_mismatch/);
  for (const bad of [{ article: 'other' }, { quantity: 3 }, { catalogPartId: 'other' }, { defectId: 'other' }])
    assert.throws(() => projectDefectParts(current, scope, [part], [{ ...proof, ...bad }]), /review_selection_mismatch/);
});
test('invalid lines, duplicate line IDs and unsolicited reviews are rejected', () => {
  assert.throws(() => projectDefectParts(current, scope, [{ ...part, defectId: 'unknown' }], []), /unknown_defect/);
  assert.throws(() => projectDefectParts(current, scope, [part, part], []), /duplicate_line/);
  assert.throws(() => projectDefectParts(current, scope, [part], [proof, proof]), /duplicate_line/);
  assert.throws(() => projectDefectParts(current, scope, [], [proof]), /review_selection_mismatch/);
  assert.throws(() => projectDefectParts(current, scope, [{ ...part, quantity: 0 }], []));
  assert.throws(() => projectDefectParts(current, scope, [{ ...part, state: 'confirmed_for_planning' }], []));
});
test('empty list is valid; separate defect lines are not silently aggregated', () => {
  assert.deepEqual(projectDefectParts(current, scope, [], []).lines, []);
  const lines = projectDefectParts(current, scope, [part, { ...part, lineId: 'second' }], []).lines;
  assert.equal(lines.length, 2);
  assert.equal(lines[1].state, 'needs_compatibility');
});
