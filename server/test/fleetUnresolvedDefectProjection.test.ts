import test from 'node:test';
import assert from 'node:assert/strict';
import { createDefectSheet, confirmDefectSheet, reviseDefectSheet } from '../src/domain/fleetDefectSheet.ts';
import { projectUnresolvedDefects, DefectControlError, type DefectFollowupEvent } from '../src/domain/fleetUnresolvedDefectProjection.ts';

const t = '2026-12-01T10:00:00Z', now = '2026-12-02T10:00:00Z';
const actor = { actorId: 'mechanic', ownerId: 'owner', vehicleId: 'truck', canEdit: true, canConfirm: true };
const access = { organizationId: 'org', ownerId: 'owner', vehicleId: 'truck', canRead: true };
const observation = { observedAt: t, outcome: 'defects_recorded',
  defects: [{ id: 'd1', component: 'Пневмосистема', description: 'Замечание' }] };
const sheet = confirmDefectSheet(createDefectSheet('sheet', observation, actor, t), 1, 'Подтверждено', actor, t);
const scope = { organizationId: 'org', ownerId: 'owner', vehicleId: 'truck', sheetId: 'sheet', revision: 2, defectId: 'd1' };
const plan: DefectFollowupEvent = { scope, kind: 'plan', eventId: 'e1', sequence: 1, at: t,
  actorId: 'mechanic', reason: 'Запланирован ремонт', responsibleId: 'worker', dueAt: '2026-12-01T20:00:00Z' };
const close: DefectFollowupEvent = { scope, kind: 'close', eventId: 'e2', sequence: 2,
  at: '2026-12-02T08:00:00Z', actorId: 'mechanic', reviewerId: 'reviewer', reason: 'Проверен результат', evidenceId: 'proof1' };
const view = (events: readonly unknown[], complete = true) =>
  projectUnresolvedDefects({ access, sheet, history: { complete, events }, now })[0]!;

test('missing follow-up is unresolved, never evidence of repair', () => {
  assert.equal(view([]).status, 'unresolved');
  assert.equal(view([]).responsibleId, null);
});
test('explicit assignment with elapsed deadline is overdue, not closed', () => {
  assert.equal(view([plan]).status, 'overdue');
  assert.equal(view([plan]).responsibleId, 'worker');
  assert.equal(view([plan]).closureEvidenceId, null);
});
test('exact explicit verified closure is distinct from vehicle fitness', () => {
  const result = view([close, plan]);
  assert.equal(result.status, 'closure_confirmed');
  assert.equal(result.closureEvidenceId, 'proof1');
  assert.deepEqual(result.history.map(e => e.eventId), ['e1', 'e2']);
  assert.equal('roadworthy' in result, false);
});
test('reopened issue requires a new plan without losing history', () => {
  const result = view([plan, close, { scope, kind: 'reopen', eventId: 'e3', sequence: 3,
    at: now, actorId: 'mechanic', reason: 'Дефект обнаружен повторно' }]);
  assert.equal(result.status, 'unresolved');
  assert.equal(result.dueAt, null);
  assert.equal(result.history.length, 3);
});
test('partial history cannot confirm closure or assert absence of issues', () => {
  assert.equal(view([close], false).status, 'history_unavailable');
  assert.equal(view([close], false).closureEvidenceId, null);
});
test('foreign scope and stale revisions fail closed', () => {
  for (const change of [{ organizationId: 'other' }, { revision: 1 }, { defectId: 'other' }])
    assert.throws(() => view([{ ...plan, scope: { ...scope, ...change } }]), DefectControlError);
  assert.throws(() => projectUnresolvedDefects({ access: { ...access, canRead: false }, sheet,
    history: { complete: true, events: [] }, now }), DefectControlError);
});
test('duplicate, missing sequence, future event and post-closure changes are rejected', () => {
  assert.throws(() => view([plan, plan]), DefectControlError);
  assert.throws(() => view([close]), DefectControlError);
  assert.throws(() => view([{ ...plan, at: '2026-12-03T10:00:00Z' }]), DefectControlError);
  assert.throws(() => view([plan, close, { ...plan, eventId: 'e3', sequence: 3, at: now }]), DefectControlError);
});
test('draft revision cannot replace last confirmed history or silently close defects', () => {
  const draft = reviseDefectSheet(sheet, 2, { observedAt: now, outcome: 'no_defects_observed', defects: [] }, actor, now);
  assert.throws(() => projectUnresolvedDefects({ access, sheet: draft, history: { complete: true, events: [] }, now }), DefectControlError);
});
