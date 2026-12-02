import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { setup, ok, type T } from './helpers.ts';

// Only the existing disposable test database; no real user documents.
type Account = Awaited<ReturnType<T['login']>>;
let t: T;
let master: Account, other: Account, admin: Account;
let approvedPassport: string, replacementPassport: string, otherPassport: string;
const jpeg = () => Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), randomBytes(20_000)]);
const filePath = (id: string) => '/api/documents/' + id + '/file';
const deletion = '/api/performer/documents/confidential';
const upload = async (account: Account, kind: string, bytes = jpeg()) =>
  ok(await t.api('POST', '/api/performer/documents', {
    kind, dataUrl: 'data:image/jpeg;base64,' + bytes.toString('base64'),
  }, account.token)).id as string;
const review = (id: string, token = admin.token) =>
  t.api('POST', '/api/admin/documents/' + id, { status: 'approved' }, token);
async function raw(id: string, token?: string) {
  return fetch(t.base + filePath(id), {
    headers: token ? { authorization: 'Bearer ' + token } : {},
  });
}
async function unavailable(id: string, token: string, status = 404) {
  const response = await raw(id, token);
  assert.equal(response.status, status);
  assert.match(response.headers.get('cache-control') ?? '', /no-store/i);
  assert.doesNotMatch(response.headers.get('content-type') ?? '', /^image\//i);
  await response.arrayBuffer();
}
async function countDocuments(userId: string) {
  return Number((await t.db.one<{ n: number }>(
    'select count(*)::int as n from documents where user_id=$1', [userId]))?.n);
}
before(async () => {
  t = await setup();
  await t.app.settings.set('verification', { requireDocs: true }, null);
  master = await t.login('+79996662101', 'master');
  other = await t.login('+79996662102', 'master');
  admin = await t.login('+79990000001');
  for (const actor of [master, other]) {
    ok(await t.api('PUT', '/api/performer/profile', {
      kind: 'master', name: 'Синтетический профиль', specialties: ['electric'],
    }, actor.token));
  }
  otherPassport = await upload(other, 'passport');
});
after(async () => { if (t) await t.close(); });

test('replacing a pending photo invalidates its old direct ID and moderation action', async () => {
  const old = await upload(master, 'passport');
  const bytes = jpeg();
  const next = await upload(master, 'passport', bytes);
  assert.notEqual(old, next);
  for (const actor of [master, admin]) await unavailable(old, actor.token);
  assert.equal((await review(old)).status, 404);
  const own = await raw(next, master.token);
  assert.equal(own.status, 200);
  assert.match(own.headers.get('cache-control') ?? '', /no-store/i);
  assert.equal(own.headers.get('x-content-type-options'), 'nosniff');
  assert.deepEqual(Buffer.from(await own.arrayBuffer()), bytes);
  await unavailable(next, other.token, 403);
  const guest = await raw(next);
  assert.equal(guest.status, 401);
  assert.match(guest.headers.get('cache-control') ?? '', /no-store/i);
  await guest.arrayBuffer();
  approvedPassport = next;
});

test('approved historical photo is retained on replacement, but cannot approve the new revision', async () => {
  for (const id of [approvedPassport, await upload(master, 'selfie'), await upload(master, 'car_front')]) {
    ok(await review(id));
  }
  ok(await t.api('POST', '/api/admin/performers/' + master.id + '/verify', {
    decision: 'approved',
  }, admin.token));
  replacementPassport = await upload(master, 'passport');
  assert.notEqual(replacementPassport, approvedPassport);
  const retained = await raw(approvedPassport, master.token);
  assert.equal(retained.status, 200);
  await retained.arrayBuffer();
  const oldDecision = await review(approvedPassport);
  assert.equal(oldDecision.status, 409);
  assert.equal(oldDecision.body.error, 'document_outdated');
  const result = await t.api('POST', '/api/admin/performers/' + master.id + '/verify', {
    decision: 'approved',
  }, admin.token);
  assert.equal(result.status, 409);
  assert.equal(result.body.error, 'docs_missing');
});

test('foreign target injection cannot delete another performer documents', async () => {
  const before = await countDocuments(master.id);
  assert.ok(before >= 4);
  // This account-scoped endpoint has no target parameter.
  ok(await t.api('DELETE', deletion + '?userId=' + master.id, undefined, other.token));
  assert.equal(await countDocuments(master.id), before);
  assert.equal(await countDocuments(other.id), 0);
  await unavailable(otherPassport, admin.token);
  otherPassport = await upload(other, 'passport');
  const foreign = await raw(replacementPassport, other.token);
  assert.equal(foreign.status, 403);
  await foreign.arrayBuffer();
});

test('stale staff identity must be rechecked against current role inside service', async () => {
  // A synthetic stale context models a role removed after HTTP authentication.
  // Never grant staff privileges to a real user.
  const stale = { id: other.id, roles: ['moderator'] } as
    Parameters<T['app']['documents']['file']>[0];
  const audit = () => t.db.query(
    "select actor_id from audit_log where action='document.view' and target=$1",
    [replacementPassport]);
  const prior = await audit();
  await assert.rejects(t.app.documents.file(stale, replacementPassport), /Нет доступа/);
  await assert.rejects(t.app.documents.review(stale, replacementPassport, {
    status: 'approved',
  }), /Нет доступа/);
  assert.deepEqual(await audit(), prior);
  const row = await t.db.one<{ status: string }>(
    'select status from documents where id=$1', [replacementPassport]);
  assert.equal(row?.status, 'pending');
});

test('explicit erasure removes all owner revisions, invalidates verification and preserves other account', async () => {
  ok(await t.api('DELETE', deletion, undefined, master.token));
  assert.equal(await countDocuments(master.id), 0);
  assert.equal(await countDocuments(other.id), 1);
  for (const id of [approvedPassport, replacementPassport]) {
    for (const actor of [master, admin]) await unavailable(id, actor.token);
    assert.equal((await review(id)).status, 404);
  }
  const state = ok(await t.api('GET', '/api/performer/documents', undefined, master.token));
  assert.equal(state.verification, 'pending');
  assert.equal(state.submittedAt, null);
  assert.equal(state.complete, false);
  assert.ok(state.required.every((entry: any) => entry.doc === null));
  const otherFile = await raw(otherPassport, other.token);
  assert.equal(otherFile.status, 200);
  await otherFile.arrayBuffer();
  const audit = await t.db.query(
    "select actor_id,target from audit_log where action='privacy.confidential_documents_deleted' and target=$1",
    [master.id]);
  assert.equal(audit.length, 1);
  assert.equal(audit[0].actor_id, master.id);
});

test('voluntary resubmission uses a new ID and never restores deleted file IDs', async () => {
  const next = await upload(master, 'passport');
  assert.notEqual(next, approvedPassport);
  assert.notEqual(next, replacementPassport);
  assert.equal(await countDocuments(master.id), 1);
  await unavailable(approvedPassport, admin.token);
  await unavailable(replacementPassport, master.token);
  const file = await raw(next, master.token);
  assert.equal(file.status, 200);
  await file.arrayBuffer();
  const state = ok(await t.api('GET', '/api/performer/documents', undefined, master.token));
  assert.equal(state.verification, 'pending');
  assert.equal(state.complete, false);
  assert.equal(state.required.find((entry: any) => entry.kind === 'passport').doc.id, next);
});
