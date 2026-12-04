import test from 'node:test';
import assert from 'node:assert/strict';
import { createDefectSheet, reviseDefectSheet, confirmDefectSheet,
  DefectSheetError, type DefectAccess } from '../src/domain/fleetDefectSheet.ts';

const t = '2026-11-30T12:00:00Z';
const later = '2026-11-30T12:05:00Z';
const editor: DefectAccess = { actorId: 'mechanic', ownerId: 'fleet-a',
  vehicleId: 'vehicle-a', canEdit: true, canConfirm: false };
const reviewer: DefectAccess = { ...editor, actorId: 'owner', canEdit: false, canConfirm: true };
const observed = () => ({ observedAt: t, odometerKm: 120000, outcome: 'defects_recorded',
  defects: [{ id: 'd1', component: 'Пневмосистема', description: 'Следы утечки',
    recommendedWork: 'Проверить герметичность', photoIds: ['photo1'] }] });
const fails = (code: string) => (error: unknown) =>
  error instanceof DefectSheetError && error.code === code;

test('immutable version history separates observer and confirmer', () => {
  const raw = observed();
  const first = createDefectSheet('sheet1', raw, editor, t);
  raw.defects[0].photoIds.push('photo2');
  assert.deepEqual(first.observation.defects[0].photoIds, ['photo1']);
  const confirmed = confirmDefectSheet(first, 1, 'Осмотр подтверждён', reviewer, later);
  assert.equal(confirmed.revision, 2);
  assert.equal(confirmed.previousRevision, 1);
  assert.equal(confirmed.observedBy, 'mechanic');
  assert.equal(confirmed.confirmation?.by, 'owner');
  assert.equal(first.status, 'draft');
  assert.equal(first.confirmation, null);
  const amended = reviseDefectSheet(confirmed, 2, observed(), editor, later);
  assert.equal(amended.revision, 3);
  assert.equal(amended.status, 'draft');
  assert.equal(amended.confirmation, null);
  assert.equal(confirmed.status, 'confirmed');
  amended.observation.defects[0].photoIds.push('different');
  assert.deepEqual(confirmed.observation.defects[0].photoIds, ['photo1']);
});
test('foreign scope, read-only actor and unapproved confirmation are denied', () => {
  const first = createDefectSheet('sheet1', observed(), editor, t);
  assert.throws(() => reviseDefectSheet(first, 1, observed(),
    { ...editor, ownerId: 'fleet-b' }, later), fails('forbidden'));
  assert.throws(() => confirmDefectSheet(first, 1, 'ok',
    { ...reviewer, vehicleId: 'vehicle-b' }, later), fails('forbidden'));
  assert.throws(() => confirmDefectSheet(first, 1, 'ok', editor, later), fails('forbidden'));
  assert.throws(() => createDefectSheet('sheet2', observed(), reviewer, t), fails('forbidden'));
});
test('stale versions and repeat confirmation rejected', () => {
  const first = createDefectSheet('sheet1', observed(), editor, t);
  const second = reviseDefectSheet(first, 1, observed(), editor, later);
  assert.throws(() => confirmDefectSheet(second, 1, 'ok', reviewer, later), fails('revision_conflict'));
  const confirmed = confirmDefectSheet(second, 2, 'ok', reviewer, later);
  assert.throws(() => confirmDefectSheet(confirmed, 3, 'ok', reviewer, later), fails('invalid_transition'));
});
test('incomplete observation is not a confirmed clean inspection', () => {
  const incomplete = createDefectSheet('sheet1', { observedAt: t,
    outcome: 'incomplete', defects: [] }, editor, t);
  assert.throws(() => confirmDefectSheet(incomplete, 1, 'ok', reviewer, later), fails('invalid_transition'));
  const clean = reviseDefectSheet(incomplete, 1, { observedAt: t,
    outcome: 'no_defects_observed', defects: [] }, editor, later);
  assert.equal(confirmDefectSheet(clean, 2, 'ok', reviewer, later).observation.outcome,
    'no_defects_observed');
  assert.throws(() => createDefectSheet('sheet2', { ...observed(),
    outcome: 'no_defects_observed' }, editor, t));
  assert.throws(() => createDefectSheet('sheet2', { ...observed(), defects: [] }, editor, t));
});
test('validation rejects duplicate ids, external URLs, extra fields and invalid timestamps', () => {
  const input = observed();
  assert.throws(() => createDefectSheet('sheet1',
    { ...input, defects: [input.defects[0], input.defects[0]] }, editor, t));
  assert.throws(() => createDefectSheet('sheet1', { ...input,
    defects: [{ ...input.defects[0], photoIds: ['photo1', 'photo1'] }] }, editor, t));
  assert.throws(() => createDefectSheet('sheet1', { ...input,
    defects: [{ ...input.defects[0], photoIds: ['https://outside.test/p.jpg'] }] }, editor, t));
  assert.throws(() => createDefectSheet('sheet1', { ...input, ownerId: 'fleet-b' }, editor, t));
  assert.throws(() => createDefectSheet('sheet1', { ...input, observedAt: later }, editor, t),
    fails('invalid_time'));
  assert.throws(() => createDefectSheet('sheet1', { ...input, odometerKm: -1 }, editor, t));
  const first = createDefectSheet('sheet1', input, editor, later);
  assert.throws(() => reviseDefectSheet(first, 1, input, editor, t), fails('invalid_time'));
});
