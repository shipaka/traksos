import test from 'node:test';
import assert from 'node:assert/strict';
import { partnerJoinAccount, partnerJoinNeedsSpecialties, partnerJoinOffer, partnerJoinLabel, partnerJoinConfirmed, partnerJoinDestination } from '../../web/src/screens/partnerJoinPresentation20261209.ts';

test('hidden hybrid selection cannot constrain tow or insurer onboarding', () => {
  for (const role of ['tow', 'insurer'] as const) {
    assert.equal(partnerJoinAccount(role, true), role);
    assert.equal(partnerJoinNeedsSpecialties(role, true), false);
  }
  assert.equal(partnerJoinNeedsSpecialties('master', false), true);
  assert.equal(partnerJoinNeedsSpecialties('service', false), false);
  assert.equal(partnerJoinNeedsSpecialties('service', true), true);
  assert.equal(partnerJoinAccount('service', true), 'master_service');
});
test('insurer agreement and hybrid account summary are role-specific', () => {
  assert.equal(partnerJoinOffer('insurer'), '#/offer/insurer');
  assert.equal(partnerJoinOffer('master'), '#/offer/performer');
  assert.equal(partnerJoinLabel('service', true), 'Выездной мастер и СТО');
  assert.equal(partnerJoinLabel('tow', true), 'Эвакуаторщик');
});
test('registration destination cannot be inferred from selection alone', () => {
  assert.equal(partnerJoinConfirmed(['client'], 'tow', false), false);
  assert.equal(partnerJoinDestination(['client'], 'tow'), null);
  assert.equal(partnerJoinConfirmed(['service'], 'service', true), false);
  assert.equal(partnerJoinConfirmed(['master','service'], 'service', true), true);
  assert.equal(partnerJoinDestination(['tow'], 'tow'), '#/work/profile');
  assert.equal(partnerJoinDestination(['insurer'], 'insurer'), '#/insurance');
});
