import {test} from 'node:test';
import assert from 'node:assert/strict';
import {calendarDisplayDays} from '../../web/src/screens/clientCalendarDisplayDays.ts';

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
