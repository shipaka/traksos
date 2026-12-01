import assert from 'node:assert/strict';
import test from 'node:test';
import { randomUUID } from 'node:crypto';
import type { Queryable } from '../src/db/index.ts';
import { HttpError } from '../src/http/router.ts';
import { createDefectSheet, confirmDefectSheet, reviseDefectSheet } from '../src/domain/fleetDefectSheet.ts';
import type { DefectOrganizationGrant, DefectOrganizationRequest } from '../src/services/fleetOrganizationDefectRead.ts';
import type { DefectPartReview } from '../src/domain/fleetDefectPartsProjection.ts';
import { FleetDefectPartsRead, type DefectPartsReadPolicy } from '../src/services/fleetDefectPartsRead.ts';

const status = (n: number) => (error: unknown) => error instanceof HttpError && error.status === n;
function fixture() {
  const request: DefectOrganizationRequest = {
    actor: { id: randomUUID(), status: 'active', roles: ['client'], owner_id: null, name: null, phone: '' },
    organizationId: randomUUID(), vehicleId: randomUUID(),
  };
  const grant: DefectOrganizationGrant = {
    actorId: request.actor.id, organizationId: request.organizationId, vehicleId: request.vehicleId,
    legacyOwnerId: randomUUID(), membershipId: randomUUID(), vehicleScopeId: randomUUID(), canReadDefectSheets: true,
  };
  const sheet = randomUUID(), at = '2026-12-01T10:00:00Z';
  const access = { actorId: grant.actorId, ownerId: grant.legacyOwnerId, vehicleId: grant.vehicleId,
    canEdit: true, canConfirm: true };
  const observation = { observedAt: at, outcome: 'defects_recorded',
    defects: [{ id: 'd1', component: 'Пневмосистема', description: 'Дефект' }] };
  const draft = createDefectSheet(sheet, observation, access, at);
  const current = confirmDefectSheet(draft, 1, 'Подтверждено', access, at);
  const amended = reviseDefectSheet(current, 2, observation, access, at);
  const item = { lineId: 'l1', defectId: 'd1', catalogPartId: 'p1', article: '0001', quantity: 1 };
  const proof: DefectPartReview = { ...item, ownerId: grant.legacyOwnerId, vehicleId: grant.vehicleId,
    sheetId: sheet, revision: 2, compatibility: 'compatible', compatibilityEvidenceId: 'e1',
    mechanicConfirmation: { actorId: grant.actorId, evidenceId: 'm1' } };
  const state = { reads: 0, checks: 0, reviews: 0, allowed: true, revoke: false,
    missing: false, changeSheet: false, changeReview: false, changeEvidence: false,
    wrongSnapshot: false };
  const q = { async one(sql: string, params: unknown[]) {
    state.reads++;
    assert.match(sql, /s\.organization_id=\$2/);
    assert.match(sql, /order by r\.revision desc limit 1/);
    assert.deepEqual(params, [sheet, request.organizationId, request.vehicleId, grant.legacyOwnerId]);
    if (state.missing) return null;
    const value = state.changeSheet && state.reads > 1 ? amended : current;
    return { revision: value.revision, snapshot: state.wrongSnapshot ? { ...value, ownerId: 'wrong' } : value };
  }, async query() { throw new Error('unexpected query'); } } as unknown as Queryable;
  const policy: DefectPartsReadPolicy = {
    async authorize(tx, ctx) {
      assert.equal(tx, q); assert.equal(ctx.membershipId, grant.membershipId);
      assert.equal(ctx.organizationId, request.organizationId); assert.equal(ctx.sheetId, sheet);
      state.checks++;
      return state.allowed && !(state.revoke && state.checks > 1);
    },
    async reviews(tx, ctx, selections) {
      assert.equal(tx, q); assert.equal(ctx.vehicleScopeId, grant.vehicleScopeId);
      assert.deepEqual(selections, [item]); state.reviews++;
      return { version: state.changeReview && state.reviews > 1 ? 'v2' : 'v1',
        reviews: [state.changeEvidence && state.reviews > 1 ? { ...proof, compatibilityEvidenceId: 'e2' } : proof] };
    },
  };
  const reader = new FleetDefectPartsRead({
    async withAccess<T>(_req: DefectOrganizationRequest,
      read: (tx: Queryable, g: DefectOrganizationGrant) => Promise<T>) {
      return read(q, grant);
    },
  }, policy);
  return { request, grant, sheet, item, state, reader,
    run: () => reader.read(request, sheet, 2, [item]) };
}
test('P12-04 B uses scoped latest revision and two independent review/authority checks', async () => {
  const f = fixture();
  const result = await f.run();
  assert.deepEqual(result, { sheetId: f.sheet, revision: 2, lines: [
    { ...f.item, component: 'Пневмосистема', state: 'confirmed_for_planning' },
  ] });
  assert.equal(f.state.reads, 2); assert.equal(f.state.reviews, 2); assert.equal(f.state.checks, 2);
});
test('P12-04 B denies missing read grant or independent planning authority before query', async () => {
  const f = fixture(); (f.grant as { canReadDefectSheets: boolean }).canReadDefectSheets = false;
  await assert.rejects(f.run(), status(403)); assert.equal(f.state.reads, 0);
  const g = fixture(); g.state.allowed = false;
  await assert.rejects(g.run(), status(403)); assert.equal(g.state.reads, 0);
});
test('P12-04 B denies wrong organizational grant and inconsistent canonical snapshot', async () => {
  const f = fixture(); (f.grant as { organizationId: string }).organizationId = randomUUID();
  await assert.rejects(f.run(), status(403)); assert.equal(f.state.reads, 0);
  const g = fixture(); g.state.wrongSnapshot = true;
  await assert.rejects(g.run(), status(403)); assert.equal(g.state.reviews, 0);
});
test('P12-04 B missing sheet has no legacy fallback; invalid selection never reaches reviewer', async () => {
  const f = fixture(); f.state.missing = true;
  await assert.rejects(f.run(), status(404)); assert.equal(f.state.reviews, 0);
  const g = fixture();
  await assert.rejects(g.reader.read(g.request, g.sheet, 2, [{ ...g.item, quantity: -1 }]));
  assert.equal(g.state.reviews, 0);
});
test('P12-04 B amendment during review denies release', async () => {
  const f = fixture(); f.state.changeSheet = true;
  await assert.rejects(f.run(), status(409));
});
test('P12-04 B changed review version or evidence denies release', async () => {
  const f = fixture(); f.state.changeReview = true;
  await assert.rejects(f.run(), status(409));
  const g = fixture(); g.state.changeEvidence = true;
  await assert.rejects(g.run(), status(409));
});
test('P12-04 B revoked planning authority after review denies release', async () => {
  const f = fixture(); f.state.revoke = true;
  await assert.rejects(f.run(), status(403)); assert.equal(f.state.checks, 2);
});
