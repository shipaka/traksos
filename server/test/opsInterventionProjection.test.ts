import test from 'node:test';
import assert from 'node:assert/strict';
import { projectInterventionQueue, interventionSources, type InterventionSnapshot, type InterventionRef } from '../src/domain/opsInterventionProjection.ts';

const row = (overrides: Partial<InterventionRef> = {}): InterventionRef => ({
  scope: 'platform', sourceId: 'ref-1', revision: 'r1', state: 'requires_attention',
  priority: 'normal', openedAtMs: 100, dueAtMs: null, ownerId: null, attemptCount: 0, ...overrides,
});
const snapshot = (source: InterventionSnapshot['source'], rows: InterventionRef[] = [],
  coverage: InterventionSnapshot['coverage'] = 'complete'): InterventionSnapshot => ({
  source, scope: 'platform', coverage, rows,
});
const project = (snapshots: InterventionSnapshot[], limit = 100) =>
  projectInterventionQueue({ scope: 'platform', asOfMs: 1000, snapshots, limit });

test('only all complete canonical sources permit a confirmed empty queue', () => {
  assert.equal(project([]).emptyConfirmed, false);
  assert.equal(project([snapshot('incident', [], 'partial')]).emptyConfirmed, false);
  const result = project(interventionSources.map(s => snapshot(s)));
  assert.equal(result.complete, true);
  assert.equal(result.emptyConfirmed, true);
});
test('unknown outcome and financial records always need reconciliation, never retry authority', () => {
  const result = project([snapshot('finance', [row()]), snapshot('integration', [row({state:'unknown_outcome'})])]);
  assert.equal(result.items.length, 2);
  assert.ok(result.items.every(x => x.nextStep === 'reconcile_authoritative_status'));
  assert.ok(result.items.every(x => !('retryAllowed' in x)));
});
test('priority, overdue, deadline and stable source reference order; limit does not hide count', () => {
  const result = project([snapshot('incident', [
    row({sourceId:'normal',dueAtMs:500}),
    row({sourceId:'critical-later',priority:'critical',dueAtMs:1200}),
    row({sourceId:'critical-overdue',priority:'critical',dueAtMs:1000}),
    row({sourceId:'critical-first',priority:'critical',dueAtMs:200}),
  ])], 2);
  assert.deepEqual(result.items.map(x => x.sourceId), ['critical-first','critical-overdue']);
  assert.equal(result.items[1]?.overdue, true);
  assert.equal(result.observedCount, 4);
  assert.equal(result.truncated, true);
});
test('resolved records excluded; open references with identical ids in distinct namespaces preserved', () => {
  const result = project([snapshot('document', [row(),row({sourceId:'closed',state:'verified_resolved'})]),
    snapshot('dispute', [row()])]);
  assert.equal(result.observedCount, 2);
  assert.equal(result.items[0]?.source, 'dispute');
});
test('duplicate sources, conflicting reference revisions and wrong scopes fail closed', () => {
  assert.throws(() => project([snapshot('finance'),snapshot('finance')]), /invalid_intervention_snapshot/);
  assert.throws(() => project([snapshot('finance',[row(),row({revision:'r2'})])]), /invalid_intervention_record/);
  assert.throws(() => project([snapshot('incident',[row({scope:'other'})])]), /invalid_intervention_record/);
});
test('invalid times and unavailable source carrying data are rejected', () => {
  assert.throws(() => project([snapshot('incident',[row({dueAtMs:99})])]), /invalid_intervention_record/);
  assert.throws(() => project([snapshot('incident',[row({openedAtMs:1001})])]), /invalid_intervention_record/);
  assert.throws(() => project([snapshot('incident',[row()],'unavailable')]), /invalid_intervention_snapshot/);
});
test('unrecognized source adapter payload fields never escape into read model', () => {
  const privateRow = {...row(), token:'private', rawBankResponse:'private'};
  const result = project([snapshot('finance',[privateRow])]);
  assert.equal('token' in result.items[0]!, false);
  assert.equal('rawBankResponse' in result.items[0]!, false);
  assert.equal(result.complete, false);
});
