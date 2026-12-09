import {test} from 'node:test';
import assert from 'node:assert/strict';
import {archiveTab,archiveEnd,archiveMatches,calendarDisplayDays} from '../../web/src/screens/clientArchiveView.ts';
test('archive URL and exact terminal dates',()=>{
  assert.equal(archiveTab('#/orders?tab=hist'),'hist');
  assert.equal(archiveTab('#/orders?tab=invalid'),'now');
  assert.ok(archiveEnd({created_at:'2026-01-01',completed_at:'2026-11-01'})>archiveEnd({created_at:'2026-09-01',cancelled_at:'2026-09-02'}));
  assert.equal(archiveMatches({number:42,status:'closed',vehicle:{brand:'DAF'}},'№42','completed'),true);
  assert.equal(archiveMatches({number:42,status:'closed'},'42','cancelled'),false);
});
test('Moscow overnight interval appears on both days but exact midnight end does not',()=>{
  const item={kind:'roadside',day:'2026-12-01',starts_at:'2026-12-01T20:30:00Z',ends_at:'2026-12-01T22:00:00Z'};
  assert.deepEqual(calendarDisplayDays(item,'2026-12-01','2026-12-07'),['2026-12-01','2026-12-02']);
  assert.deepEqual(calendarDisplayDays({...item,ends_at:'2026-12-01T21:00:00Z'},'2026-12-01','2026-12-07'),['2026-12-01']);
  assert.deepEqual(calendarDisplayDays(item,'2026-12-02','2026-12-02'),['2026-12-02']);
});
