import test from 'node:test';
import assert from 'node:assert/strict';
import { projectStoEmployeeWorkTime, type StoWorkEvent } from '../src/domain/stoEmployeeWorkTime.js';

const scope = { stationId: 'sto-1', employeeId: 'employee-1' };
type Action = Exclude<StoWorkEvent['action'], 'correct'>;
const step = (revision: number, bookingId: string, action: Action, recordedAtMs: number): StoWorkEvent => ({
  ...scope, id: 'event-' + revision, expectedRevision: revision, actorId: scope.employeeId,
  bookingId, action, recordedAtMs,
});
const correction = (revision: number, bookingId: string, recordedAtMs: number,
  intervals: { startMs: number; endMs: number }[]): Extract<StoWorkEvent,{action:'correct'}> => ({
  ...scope, id: 'event-' + revision, expectedRevision: revision, actorId: 'supervisor-1',
  bookingId, action: 'correct', recordedAtMs, intervals, reason: 'Correct recorded intervals',
});
const project = (...events: StoWorkEvent[]) => projectStoEmployeeWorkTime({ ...scope, events });

test('P12-11 counts closed work segments, not paused time or active elapsed time', () => {
  const events = [step(0,'a','start',100), step(1,'a','pause',200),
    step(2,'a','resume',400), step(3,'a','finish',550), step(4,'b','start',600)];
  const result = project(...events);
  assert.equal(result.recordedClosedMs, 250);
  assert.equal(result.activeBooking,'b');
  assert.equal(result.bookings[1].recordedClosedMs,0);
  assert.equal(result.bookings[1].activeSinceMs,600);
  assert.equal(result.revision,5);
});

test('employee may switch bookings after pause and finish a paused booking', () => {
  const r = project(step(0,'a','start',0),step(1,'a','pause',20),
    step(2,'b','start',20),step(3,'a','finish',30),step(4,'b','finish',40));
  assert.equal(r.recordedClosedMs,40);
  assert.equal(r.activeBooking,null);
  assert.deepEqual(r.bookings.map(b => b.state),['finished','finished']);
});

test('reject concurrent active work and invalid transitions', () => {
  assert.throws(() => project(step(0,'a','start',0),step(1,'b','start',10)), /cannot start/);
  assert.throws(() => project(step(0,'a','start',0),step(1,'a','resume',10)), /cannot resume/);
  assert.throws(() => project(step(0,'a','start',0),step(1,'a','finish',10),
    step(2,'a','pause',20)), /booking not open/);
});

test('reject wrong identity, duplicate events, stale revision, backwards time', () => {
  const first = step(0,'a','start',10);
  assert.throws(() => project({ ...first, stationId:'other' }), /outside/);
  assert.throws(() => project({ ...first, actorId:'other' }), /actor/);
  assert.throws(() => project(first, first), /duplicate/);
  assert.throws(() => project(first, step(2,'a','finish',20)), /stale/);
  assert.throws(() => project(first, step(1,'a','finish',9)), /timestamp/);
});

test('correction replaces recorded intervals without modifying original events', () => {
  const start = step(0,'a','start',100), finish = step(1,'a','finish',200);
  const event = correction(2,'a',300,[{startMs:110,endMs:150}]);
  const before = project(start,finish);
  const after = project(start,finish,event);
  assert.equal(before.recordedClosedMs,100);
  assert.equal(after.recordedClosedMs,40);
  assert.equal(after.bookings[0].corrections,1);
  assert.equal(after.bookings[0].finishedAtMs,200);
  assert.equal(project(start,finish).recordedClosedMs,100);
});

test('correction fails closed on overlap, unordered segments, future or blank reason', () => {
  const events = [step(0,'a','start',100),step(1,'a','finish',200),
    step(2,'b','start',210),step(3,'b','finish',300)];
  assert.throws(() => project(...events,correction(4,'b',400,[{startMs:190,endMs:250}])), /overlap/);
  assert.throws(() => project(...events,correction(4,'b',400,[{startMs:260,endMs:270},{startMs:250,endMs:255}])), /ordered/);
  assert.throws(() => project(...events,correction(4,'b',400,[{startMs:280,endMs:310}])), /invalid correction/);
  assert.throws(() => project(...events,{...correction(4,'b',400,[]),reason:' '}), /reason/);
});

test('corrections require finished booking; empty replacement is explicit and audited', () => {
  const s = step(0,'a','start',100);
  assert.throws(() => project(s,correction(1,'a',200,[])), /finished/);
  const r = project(s,step(1,'a','finish',150),correction(2,'a',200,[]));
  assert.equal(r.recordedClosedMs,0);
  assert.equal(r.bookings[0].corrections,1);
});
