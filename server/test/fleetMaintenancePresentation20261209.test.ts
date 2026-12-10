import test from 'node:test';
import assert from 'node:assert/strict';
import {dateLabel,mskToday,revisionChanged,maintenanceReceiptMatches,reminderReceiptMatches,reminderPreview} from '../../web/src/screens/fleetMaintenancePresentation20261209.ts';
const item={id:'2',kind:'maintenance' as const,dueOn:'2026-12-20',source:'owner_confirmed' as const};
test('maintenance confirmation compares request, receipt and fresh revision',()=>{
  const body={kind:'maintenance',dueOn:'2026-12-20',expectedRevisionId:'1'};
  assert.ok(maintenanceReceiptMatches(body,{item},[item]));
  assert.equal(maintenanceReceiptMatches(body,{item},[{...item,id:'3'}]),false);
  assert.equal(maintenanceReceiptMatches(body,{item},[{...item,dueOn:'2026-12-02'}]),false);
  assert.equal(maintenanceReceiptMatches(body,{},[item]),false);
  assert.ok(revisionChanged('1','2'));
  assert.equal(revisionChanged(null,null),false);
});
test('calendar is Moscow-date based and labels preserve day',()=>{
  assert.equal(mskToday(new Date('2026-12-08T22:00:00Z')),'2026-12-09');
  assert.equal(dateLabel('2026-12-02'),'02.12.2026');
});
test('reminder normalization, invalid position and exact confirmation',()=>{
  assert.deepEqual(reminderPreview('3, 10, 3').days,[10,3]);
  assert.match(reminderPreview('7,367').error,/№2/);
  assert.deepEqual(reminderPreview('').days,[]);
  assert.deepEqual(reminderPreview('0').days,[0]);
  assert.ok(reminderReceiptMatches({leadDays:[10,3]},{leadDays:[10,3]},[10,3]));
  assert.equal(reminderReceiptMatches({leadDays:[10,3]},{leadDays:[10,3]},[14,7,0]),false);
});
