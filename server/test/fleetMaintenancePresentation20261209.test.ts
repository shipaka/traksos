import test from 'node:test';
import assert from 'node:assert/strict';
import {dateLabel,mskToday,mskDayRefreshDelay,maintenanceDueLabel,revisionChanged,maintenanceReceiptMatches,reminderReceiptMatches,reminderPreview} from '../../web/src/screens/fleetMaintenancePresentation20261209.ts';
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

test('maintenance countdown uses Moscow civil days, with unknown dates and year boundaries',()=>{
  assert.equal(maintenanceDueLabel('2027-01-02','2026-12-31'),'До срока: 2 дн. (МСК).');
  assert.equal(maintenanceDueLabel('2026-12-31','2026-12-31'),'Срок сегодня (МСК).');
  assert.equal(maintenanceDueLabel('2026-12-30','2026-12-31'),'Просрочено на 1 дн. (МСК).');
  assert.equal(maintenanceDueLabel('2028-03-01','2028-02-28'),'До срока: 2 дн. (МСК).');
  assert.equal(maintenanceDueLabel(null,'2026-12-31'),'Срок неизвестен.');
  assert.equal(maintenanceDueLabel('2026-02-30','2026-12-31'),'Срок неизвестен.');
  assert.equal(maintenanceDueLabel('2026-12-31','invalid'),'Срок неизвестен.');
  assert.equal(maintenanceDueLabel('2026-12-31',mskToday(new Date('2026-12-30T20:59:59.999Z'))),'До срока: 1 дн. (МСК).');
  assert.equal(maintenanceDueLabel('2026-12-31',mskToday(new Date('2026-12-30T21:00:00.000Z'))),'Срок сегодня (МСК).');
  assert.equal(maintenanceDueLabel('2028-02-29','2028-03-01'),'Просрочено на 1 дн. (МСК).');
  assert.equal(maintenanceDueLabel('2027-02-29','2027-03-01'),'Срок неизвестен.');
  assert.equal(maintenanceDueLabel('2026-12-30T21:00:00Z','2026-12-31'),'Срок неизвестен.');
  const equivalent=['2026-12-30T21:15:00Z','2026-12-30T13:15:00-08:00','2026-12-31T10:15:00+13:00'];
  assert.deepEqual(equivalent.map(value=>mskToday(new Date(value))),['2026-12-31','2026-12-31','2026-12-31']);
  assert.deepEqual(equivalent.map(value=>maintenanceDueLabel('2027-01-01',mskToday(new Date(value)))),Array(3).fill('До срока: 1 дн. (МСК).'));
});

test('visible countdown schedules the next minute, including Moscow midnight',()=>{
  const before=Date.parse('2026-12-30T20:59:59.999Z');
  assert.equal(mskDayRefreshDelay(before),1);
  assert.equal(mskToday(new Date(before)),'2026-12-30');
  assert.equal(mskToday(new Date(before+mskDayRefreshDelay(before))),'2026-12-31');
  assert.equal(mskDayRefreshDelay(before+1),60_000);
  assert.equal(mskDayRefreshDelay(before+1001),59_000);
  assert.equal(mskDayRefreshDelay(-1),1);
  assert.equal(mskDayRefreshDelay(NaN),60_000);
});
