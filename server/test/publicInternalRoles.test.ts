import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { setup, ok, type T } from './helpers.ts';
import { SELF_ROLES } from '../src/domain/roles.ts';

let t: T;
before(async () => { t = await setup(); });
after(() => t.close());

const internalRoles = [
  'mechanic', 'fleet_mechanic', 'accountant', 'fleet_accountant',
  'platform_accountant', 'analyst', 'advertiser', 'admin', 'moderator',
];

test('public registration role allowlist excludes employer-assigned workspaces', () => {
  assert.deepEqual([...SELF_ROLES], ['client', 'driver', 'master', 'tow', 'service', 'insurer']);
});

test('public SMS and verification cannot assign internal roles, even with a valid code', async () => {
  const phone = '+79998881939';
  for (const accountType of internalRoles) {
    const response = await t.api('POST', '/api/auth/code', { phone, purpose: 'register', accountType });
    assert.equal(response.status, 400, 'public SMS accountType: ' + accountType);
  }
  const code = ok(await t.api('POST', '/api/auth/code', { phone, purpose: 'register', accountType: 'owner' }));
  t.clock.advance(61);
  const credentials = { phone, code: code.devCode, password: 'CabinetBoundary-2026!' };
  for (const role of internalRoles) {
    assert.equal((await t.api('POST', '/api/auth/verify', { ...credentials, role })).status, 400, 'public role: ' + role);
    assert.equal((await t.api('POST', '/api/auth/verify', { ...credentials, accountType: role })).status, 400, 'public accountType: ' + role);
  }
  // Invalid requests must not consume the valid code or silently grant an internal role.
  const registered = ok(await t.api('POST', '/api/auth/verify', { ...credentials, accountType: 'owner' }));
  assert.deepEqual(registered.user.roles, ['client']);
  const me = ok(await t.api('GET', '/api/me', undefined, registered.token));
  assert.deepEqual(me.roles, ['client']);
});
