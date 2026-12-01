import test from 'node:test';
import assert from 'node:assert/strict';
import {planMiniReportAnnotation} from '../src/domain/miniReportAnnotation.ts';

const id = (n: number) => '00000000-0000-4000-8000-' + String(n).padStart(12, '0');
const binding = {reportOwnerId: id(1), reportId: id(2), organizationId: id(3),
  scope: {kind: 'truck', id: id(4)}, authorityEpoch: 'epoch-1', reportDigest: 'a'.repeat(64)};
const authority = {...binding, actorId: id(5), canAnnotate: true, now: 1000};
const request = {reportId: id(2), operationId: id(6), comment: '  Проверить проводку  ', observedAt: 900};
const photo = {...binding, id: id(7), uploadedBy: id(5), state: 'protected_verified', mediaType: 'image/jpeg'};
const input = {request, authority, history: [], historyComplete: true, verifiedPhotos: []};
const plan = (patch: Partial<Parameters<typeof planMiniReportAnnotation>[0]> = {}) =>
  planMiniReportAnnotation({...input, ...patch});

test('appends only normalized annotation with server binding and timestamp', () => {
  const result = plan();
  assert.equal(result.kind, 'append');
  if (result.kind !== 'append') return;
  assert.equal(result.event.comment, 'Проверить проводку');
  assert.equal(result.event.acceptedAt, 1000);
  assert.equal(result.event.reportDigest, binding.reportDigest);
  assert.equal(result.event.actorId, id(5));
  assert.equal('canAnnotate' in result.event, false);
});
test('rejects empty annotation, spoofed actor, raw DTC overwrite and duplicate photos', () => {
  for (const r of [{...request, comment: ' '}, {...request, actorId: id(8)},
    {...request, payload: {codes: []}}, {...request, photoIds: [id(7), id(7)]}])
    assert.equal(plan({request: r}).kind, 'invalid');
});
test('denies wrong report, revoked authority and incomplete history', () => {
  assert.equal(plan({authority: {...authority, reportId: id(9)}}).kind, 'unavailable');
  assert.equal(plan({authority: {...authority, canAnnotate: false}}).kind, 'unavailable');
  assert.equal(plan({historyComplete: false}).kind, 'unavailable');
  assert.equal(plan({request: {...request, observedAt: 1001}}).kind, 'invalid');
});
test('exact idempotent retry only within current authority epoch', () => {
  const first = plan();
  assert.equal(first.kind, 'append');
  if (first.kind !== 'append') return;
  const history = [first.event];
  assert.deepEqual(plan({history}), {kind: 'replay', operationId: id(6)});
  assert.equal(plan({history, request: {...request, comment: 'different'}}).kind, 'conflict');
  assert.equal(plan({history, authority: {...authority, authorityEpoch: 'epoch-2'}}).kind, 'conflict');
  assert.equal(plan({history, authority: {...authority, actorId: id(8)}}).kind, 'conflict');
});
test('requires protected photo evidence bound to report, scope, uploader and epoch', () => {
  const r = {...request, comment: undefined, photoIds: [id(7)]};
  assert.equal(plan({request: r, verifiedPhotos: [photo]}).kind, 'append');
  for (const p of [{...photo, organizationId: id(9)}, {...photo, state: 'pending'},
    {...photo, uploadedBy: id(8)}, {...photo, authorityEpoch: 'epoch-2'},
    {...photo, reportDigest: 'b'.repeat(64)}, {...photo, mediaType: 'image/svg+xml'}])
    assert.equal(plan({request: r, verifiedPhotos: [p]}).kind, 'unavailable');
  assert.equal(plan({request: r}).kind, 'unavailable');
});
test('replay fails closed if previously verified attachment is no longer authorized', () => {
  const r = {...request, photoIds: [id(7)]};
  const first = plan({request: r, verifiedPhotos: [photo]});
  assert.equal(first.kind, 'append');
  if (first.kind !== 'append') return;
  assert.equal(plan({request: r, history: [first.event], verifiedPhotos: [photo]}).kind, 'replay');
  assert.equal(plan({request: r, history: [first.event]}).kind, 'unavailable');
});
test('rejects inconsistent and duplicate canonical history rather than truncating', () => {
  const first = plan();
  assert.equal(first.kind, 'append');
  if (first.kind !== 'append') return;
  assert.equal(plan({history: [first.event, first.event]}).kind, 'unavailable');
  assert.equal(plan({history: [{...first.event, reportOwnerId: id(9)}]}).kind, 'unavailable');
  assert.equal(plan({history: [{...first.event, reportDigest: 'b'.repeat(64)}]}).kind, 'unavailable');
  const history = Array.from({length: 500}, (_, i) => ({...first.event, operationId: id(i+100)}));
  assert.equal(plan({history}).kind, 'capacity');
});
