import assert from 'node:assert/strict';
import test from 'node:test';
import { decideNight, moscowLocalMinute, nightState, nightWindowContains, proposeNight,
  type NightAgreement } from '../src/domain/stoNightAgreement.ts';
import { NightAgreementService, type NightAgreementTx, type NightScope } from '../src/services/stoNightAgreement.ts';

const binding = {bookingId:'b1',centerId:'s1',bookingRevision:'b-v1',scheduleRevision:'s-v1'};
const policy = {startMinute:22*60,endMinute:6*60,maxDurationMinutes:480};
const now = moscowLocalMinute('2026-12-01T21:00');
const slot = {startLocal:'2026-12-01T23:00',endLocal:'2026-12-02T03:00',
  expiresMs:moscowLocalMinute('2026-12-01T22:30')};
const propose = () => proposeNight(binding,null,'customer',0,slot,policy,now);

test('valid cross-midnight window, invalid dates and intervals', () => {
  assert.equal(new Date(moscowLocalMinute(slot.startLocal)).toISOString(),'2026-12-01T20:00:00.000Z');
  assert.throws(() => moscowLocalMinute('2026-02-30T23:00'),/invalid_local_time/);
  assert.throws(() => moscowLocalMinute('2026-12-01T24:00'),/invalid_local_time/);
  assert.equal(nightWindowContains(moscowLocalMinute('2026-12-02T02:00'),
    moscowLocalMinute('2026-12-02T06:00'),policy),true);
  assert.throws(() => proposeNight(binding,null,'customer',0,
    {...slot,endLocal:'2026-12-02T07:00'},policy,now),/outside_night_window/);
});

test('acceptance requires the other party and the exact revision', () => {
  const p = propose();
  assert.equal(nightState(p,binding,now),'pending');
  assert.throws(() => decideNight(p,binding,'customer',1,'accept',now),/acceptance_not_allowed/);
  assert.throws(() => decideNight(p,binding,'station',0,'accept',now),/revision_conflict/);
  const a = decideNight(p,binding,'station',1,'accept',now);
  assert.equal(nightState(a,binding,now),'confirmed');
  assert.equal(nightState(a,binding,a.endMs),'elapsed');
  assert.throws(() => decideNight(a,binding,'station',2,'accept',now),/acceptance_not_allowed/);
});

test('expiry and revised booking or schedule invalidate acceptance', () => {
  const p = propose();
  assert.equal(nightState(p,binding,p.expiresMs),'expired');
  assert.throws(() => decideNight(p,binding,'station',1,'accept',p.expiresMs),/acceptance_not_allowed/);
  for (const live of [{...binding,bookingRevision:'b-v2'},{...binding,scheduleRevision:'s-v2'}]) {
    assert.equal(nightState(p,live,now),'stale');
    assert.throws(() => decideNight(p,live,'station',1,'accept',now),/acceptance_not_allowed/);
  }
});

test('counterproposal resets acceptance and withdrawal preserves revision history', () => {
  const p = propose();
  const q = proposeNight(binding,p,'station',1,{...slot,endLocal:'2026-12-02T04:00'},policy,now);
  const a = decideNight(q,binding,'customer',2,'accept',now);
  assert.throws(() => proposeNight(binding,a,'station',3,slot,policy,now),/withdraw_confirmed/);
  const w = decideNight(a,binding,'station',3,'withdraw',now);
  assert.equal(nightState(w,binding,now),'withdrawn');
  assert.equal(w.acceptedAtMs,now);
  assert.equal(w.revision,4);
  assert.equal(a.withdrawnAtMs,null);
});

test('service requires live scope, expected binding and CAS before writing',async () => {
  let latest: NightAgreement | null = null;
  let authorized = true, canNegotiate = true, cas = true;
  let scope: NightScope = {binding,policy,party:'customer',canNegotiate:true};
  const tx: NightAgreementTx = {
    lockAuthorizedScope:async (sessionId,bookingId) => authorized && bookingId === binding.bookingId
      ? {...scope,canNegotiate,party:sessionId === 'station' ? 'station':'customer'} : null,
    latest:async () => latest,
    append:async (_session,expected,next) => {
      if (!cas || expected !== (latest?.revision ?? 0)) return false;
      latest = next; return true;
    },
  };
  const svc = new NightAgreementService({transaction:work=>work(tx)},()=>new Date(now));
  const cmd = {bookingId:'b1',expectedRevision:0,expectedBookingRevision:'b-v1',
    expectedScheduleRevision:'s-v1',kind:'propose' as const,...slot};
  authorized=false;
  await assert.rejects(svc.change('customer',cmd),/not_found/);
  authorized=true;
  await assert.rejects(svc.change('customer',{...cmd,expectedBookingRevision:'old'}),/binding_conflict/);
  cas=false;
  await assert.rejects(svc.change('customer',cmd),/revision_conflict/);
  assert.equal(latest,null);
  cas=true;
  assert.equal((await svc.change('customer',cmd)).state,'pending');
  const accept = {...cmd,kind:'accept' as const,expectedRevision:1};
  await assert.rejects(svc.change('customer',accept),/acceptance_not_allowed/);
  canNegotiate=false;
  await assert.rejects(svc.change('station',accept),/booking_not_negotiable/);
  assert.equal((await svc.read('customer','b1')).state,'stale');
  canNegotiate=true;
  assert.equal((await svc.change('station',accept)).state,'confirmed');
  scope={...scope,binding:{...binding,scheduleRevision:'s-v2'}};
  assert.equal((await svc.read('customer','b1')).state,'stale');
});
