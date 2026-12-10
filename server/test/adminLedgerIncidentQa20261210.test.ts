import test from 'node:test';
import assert from 'node:assert/strict';
import {ledgerPeriodError,moscowObservationTime,isNextLedgerVersion} from '../../web/src/screens/adminLedgerIncidentQa20261210.ts';
test('period preserves inclusive start and exclusive end limits',()=>{
  assert.equal(ledgerPeriodError('2026-12-01','2026-12-02'),'');
  assert.match(ledgerPeriodError('2026-12-02','2026-12-01'),/позже/);
  assert.match(ledgerPeriodError('2026-02-30','2026-03-01'),/действительные/);
  assert.match(ledgerPeriodError('2025-01-01','2026-12-01'),/366/);
});
test('observation dates have Moscow time or explicit unknown',()=>{
  assert.equal(moscowObservationTime(''),'Время не подтверждено');
  assert.equal(moscowObservationTime(null),'Время не подтверждено');
  assert.match(moscowObservationTime('2026-12-09T22:00:00Z'),/10\.12\.2026.*01:00:00.*МСК/);
});
test('advance acknowledgement must increment exactly once',()=>{
  assert.equal(isNextLedgerVersion(0,1),true);
  assert.equal(isNextLedgerVersion(0,0),false);
  assert.equal(isNextLedgerVersion(1,3),false);
});
