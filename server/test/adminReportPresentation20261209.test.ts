import test from 'node:test';
import assert from 'node:assert/strict';
import {reportStatus,reportMatches,reportDeliveryHint,liveCountLabel,zoneDemandLabel,sortZoneDemand,validIncidentCounts} from '../../web/src/screens/adminReportPresentation20261209.ts';
test('report status is independent of notification delivery',()=>{
  assert.equal(reportStatus('queued'),'В очереди');assert.equal(reportStatus('open'),'Открыто');assert.equal(reportStatus('resolved'),'Решено');
  assert.ok(reportMatches('ABC-123','№ abc'));assert.equal(reportMatches('ABC-123','456'),false);
  const hint=reportDeliveryHint({delivery_configured:true,delivery_sent_at:null,status:'open',delivery_attempts:3,delivery_next_at:'2026-12-09T10:00:00Z',delivery_last_error:'private raw error'});
  assert.match(hint,/13:00:00 МСК/);assert.ok(!hint.includes('private raw error'));
});
test('live list total must be consistent across rows',()=>{
  assert.equal(liveCountLabel([{active_total:103},{active_total:103}]),'2 из 103');
  assert.match(liveCountLabel([{active_total:1},{active_total:103}]),/не подтверждено/);
});
test('demand ordering and separate incidents and stages',()=>{
  assert.equal(zoneDemandLabel(null),'Зона не указана');
  assert.equal(sortZoneDemand([{zone_id:'spb',created:30,no_performer:0},{zone_id:'gat',created:5,no_performer:3}])[0].zone_id,'gat');
  assert.ok(validIncidentCounts({total:2,multistage:1,stages:4}));
  assert.equal(validIncidentCounts({total:4,multistage:5,stages:3}),false);
});
