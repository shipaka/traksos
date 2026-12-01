import test from 'node:test';
import assert from 'node:assert/strict';
import {decodeStaffOverview,formatObservation} from '../../web/src/screens/ownerUnifiedStaffOverviewView.ts';
const observed={coverage:'observed',observedCount:0};
const partial={coverage:'partial',observedCount:2};
const base={role:'moderator',startedAt:'2026-12-01T04:00:00Z',finishedAt:'2026-12-01T04:00:01Z',
  coverage:'separate_source_observations',atomicSnapshot:false,notificationsSent:false,perSourceLimit:30,
  rows:[{source:'support',mine:observed,fallback:null}],escalation:null};
test('decode source count only; unavailable and partial never claim complete zero',()=>{
  const r=decodeStaffOverview(base,'moderator');
  assert.equal(formatObservation(r.rows[0].mine),'0');
  assert.match(formatObservation({coverage:'partial',observedCount:0}),/неполные/);
  assert.equal(formatObservation({coverage:'unavailable',observedCount:null}),'Недоступно');
});
test('moderator rejects finance, fallback, escalation and duplicate sources',()=>{
  for(const rows of [[{source:'paymentReview',mine:observed,fallback:null}],
    [{source:'support',mine:observed,fallback:partial}], [...base.rows,...base.rows]])
    assert.throws(()=>decodeStaffOverview({...base,rows},'moderator'));
  assert.throws(()=>decodeStaffOverview({...base,escalation:{coverage:'unavailable'}},'moderator'));
});
test('admin requires fallback coverage and rejects invented source or amount',()=>{
  const a={...base,role:'admin',rows:[{source:'invoiceReview',mine:partial,fallback:partial}]};
  assert.equal(decodeStaffOverview(a,'admin').rows.length,1);
  assert.throws(()=>decodeStaffOverview({...a,rows:[{source:'invoiceReview',mine:partial,fallback:null}]},'admin'));
  assert.throws(()=>decodeStaffOverview({...a,rows:[{source:'invoiceReview',mine:{coverage:'observed',observedCount:31},fallback:partial}]},'admin'));
});
