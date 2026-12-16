import {test} from 'node:test';
import assert from 'node:assert/strict';
import {calendarDisplayDays,isCalendarContinuation,parseCalendarInstant} from '../../web/src/screens/clientCalendarDisplayDays.ts';

const overnight={kind:'roadside',day:'2026-12-15',starts_at:'2026-12-15T20:25:00Z',ends_at:'2026-12-15T22:30:00Z'};
test('Moscow overnight interval appears on both visible civil days exactly once',()=>{
 assert.deepEqual(calendarDisplayDays(overnight,'2026-12-15','2026-12-17'),['2026-12-15','2026-12-16']);
 assert.deepEqual(calendarDisplayDays({...overnight,day:'2026-12-16'},'2026-12-16','2026-12-16'),['2026-12-16']);
});
test('exclusive midnight end, invalid data and ordinary booking do not create an extra day',()=>{
 assert.deepEqual(calendarDisplayDays({...overnight,ends_at:'2026-12-15T21:00:00Z'},'2026-12-15','2026-12-17'),['2026-12-15']);
 assert.deepEqual(calendarDisplayDays({...overnight,ends_at:'invalid'},'2026-12-15','2026-12-17'),['2026-12-15']);
 assert.deepEqual(calendarDisplayDays({...overnight,kind:'service'},'2026-12-15','2026-12-17'),['2026-12-15']);
 assert.deepEqual(calendarDisplayDays(overnight,'2026-12-17','2026-12-17'),[]);
 assert.deepEqual(calendarDisplayDays(overnight,'2026-12-16','2027-12-16'),[]);
});

test('calendar instants reject local time, impossible dates and malformed clock values',()=>{
 for(const value of [null,42,'2026-12-15T23:25:00','2026-02-30T20:00:00Z','2026-12-15T24:00:00Z','2026-12-15T20:60:00Z','2026-12-15T20:00:00+24:00']){
  assert.ok(Number.isNaN(parseCalendarInstant(value)),String(value));
 }
 assert.equal(parseCalendarInstant('2026-12-15T23:25:00+03:00'),Date.parse(overnight.starts_at));
 assert.equal(parseCalendarInstant('2024-02-29T20:00:00.123456Z'),Date.parse('2024-02-29T20:00:00.123Z'));
});
test('invalid interval falls back to server day without misleading continuation',()=>{
 const bad={...overnight,starts_at:'2026-12-14T20:25:00'};
 assert.deepEqual(calendarDisplayDays(bad,'2026-12-15','2026-12-17'),['2026-12-15']);
 assert.equal(isCalendarContinuation(bad,'2026-12-15'),false);
 assert.equal(isCalendarContinuation(overnight,'2026-12-16'),true);
 assert.equal(isCalendarContinuation(overnight,'2026-12-17'),false);
 assert.equal(isCalendarContinuation({...overnight,ends_at:'2026-12-15T21:00:00Z'},'2026-12-16'),false);
});
