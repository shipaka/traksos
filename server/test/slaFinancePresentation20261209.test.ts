import test from 'node:test';
import assert from 'node:assert/strict';
import {validSlaNote,slaReviewMatches,ledgerOperationMatches} from '../../web/src/screens/slaFinancePresentation20261209.ts';
test('SLA notes have explicit minimum and limit',()=>{
  assert.equal(validSlaNote('   123456789 '),false);
  assert.equal(validSlaNote('  1234567890 '),true);
  assert.equal(validSlaNote('a'.repeat(1201)),false);
});
test('review readback matches both state and normalized explanation',()=>{
  assert.equal(slaReviewMatches({review_state:'confirmed',review_note:'1234567890'},'confirmed',' 1234567890 '),true);
  assert.equal(slaReviewMatches({review_state:'excused',review_note:'1234567890'},'confirmed','1234567890'),false);
  assert.equal(slaReviewMatches({review_state:'confirmed',review_note:'old'},'confirmed','1234567890'),false);
});
test('ledger lookup searches only existing row identity or date',()=>{
  const row={id:123,order_number:456,created_at:'2026-12-09T10:00:00Z'};
  assert.equal(ledgerOperationMatches(row,'№ 123'),true);
  assert.equal(ledgerOperationMatches(row,'456'),true);
  assert.equal(ledgerOperationMatches(row,'2026-12-09'),true);
  assert.equal(ledgerOperationMatches(row,'999'),false);
});
