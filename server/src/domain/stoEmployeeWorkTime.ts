// P12-11: pure event projection for one station/employee, not payroll or billing.
// Caller supplies the complete ordered canonical stream under an employee lock.
// Actual ACL, server timestamps, booking scope and persistence are external.
export type WorkInterval = { startMs: number; endMs: number };
type EventBase = {
  id: string; stationId: string; employeeId: string; bookingId: string;
  actorId: string; recordedAtMs: number; expectedRevision: number;
};
export type StoWorkEvent = EventBase & (
  { action: 'start' | 'pause' | 'resume' | 'finish' } |
  { action: 'correct'; reason: string; intervals: readonly WorkInterval[] }
);
type BookingTime = {
  bookingId: string; state: 'working' | 'paused' | 'finished';
  activeSinceMs: number | null; intervals: WorkInterval[];
  startedAtMs: number; finishedAtMs: number | null; corrections: number;
};
const validId = (v: unknown): v is string =>
  typeof v === 'string' && v.length > 0 && v.length <= 128 && v.trim() === v;
const validTime = (v: unknown): v is number =>
  typeof v === 'number' && Number.isSafeInteger(v) && v >= 0 && v <= 8_640_000_000_000_000;
const maxEvents = 10_000;
const maxCorrectionIntervals = 256;
function requireCondition(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}
function correctedIntervals(input: readonly WorkInterval[], at: number): WorkInterval[] {
  requireCondition(Array.isArray(input) && input.length <= maxCorrectionIntervals, 'invalid correction intervals');
  const copy: WorkInterval[] = [];
  for (const i of input) {
    requireCondition(i && validTime(i.startMs) && validTime(i.endMs) &&
      i.startMs < i.endMs && i.endMs <= at, 'invalid correction interval');
    requireCondition(!copy.length || copy[copy.length - 1].endMs <= i.startMs,
      'correction intervals must be ordered and disjoint');
    copy.push({ startMs: i.startMs, endMs: i.endMs });
  }
  return copy;
}
// All current intervals are half-open; touching boundaries are permitted.
// An unfinished active interval has no known end and blocks later overlap.
function validateNoOverlap(bookings: Iterable<BookingTime>) {
  const intervals: Array<{ startMs: number; endMs: number }> = [];
  for (const b of bookings) {
    intervals.push(...b.intervals);
    if (b.activeSinceMs !== null)
      intervals.push({ startMs: b.activeSinceMs, endMs: Infinity });
  }
  intervals.sort((a,b) => a.startMs - b.startMs || a.endMs - b.endMs);
  let end = -1;
  for (const i of intervals) {
    requireCondition(i.startMs >= end, 'employee work intervals overlap');
    end = i.endMs;
  }
}
export function projectStoEmployeeWorkTime(input: {
  stationId: string; employeeId: string; events: readonly StoWorkEvent[];
}) {
  const { stationId, employeeId, events } = input;
  requireCondition(validId(stationId) && validId(employeeId), 'invalid employee scope');
  requireCondition(Array.isArray(events) && events.length <= maxEvents, 'invalid event stream size');
  const ids = new Set<string>();
  const bookings = new Map<string, BookingTime>();
  let lastRecordedAt = -1;
  let revision = 0;
  let activeBooking: string | null = null;
  for (const e of events) {
    requireCondition(e && validId(e.id) && validId(e.actorId) && validId(e.bookingId) &&
      e.stationId === stationId && e.employeeId === employeeId, 'event outside employee scope');
    requireCondition(!ids.has(e.id), 'duplicate event id');
    requireCondition(e.expectedRevision === revision, 'stale employee stream revision');
    requireCondition(validTime(e.recordedAtMs) && e.recordedAtMs >= lastRecordedAt, 'invalid event timestamp');
    const at = e.recordedAtMs;
    const b = bookings.get(e.bookingId);
    // Actor identity is canonical user ID; supervisor entitlement is checked externally.
    if (e.action !== 'correct')
      requireCondition(e.actorId === employeeId, 'employee actor required');
    switch (e.action) {
      case 'start':
        requireCondition(!b && activeBooking === null, 'cannot start booking');
        bookings.set(e.bookingId, { bookingId: e.bookingId, state: 'working',
          activeSinceMs: at, intervals: [], startedAtMs: at, finishedAtMs: null, corrections: 0 });
        activeBooking = e.bookingId;
        break;
      case 'pause':
      case 'finish':
        requireCondition(b && b.state !== 'finished', 'booking not open');
        if (e.action === 'pause') requireCondition(b.state === 'working', 'booking not working');
        if (b.activeSinceMs !== null) {
          requireCondition(activeBooking === e.bookingId, 'invalid active booking');
          if (at > b.activeSinceMs) b.intervals.push({ startMs: b.activeSinceMs, endMs: at });
          activeBooking = null;
          b.activeSinceMs = null;
        }
        b.state = e.action === 'pause' ? 'paused' : 'finished';
        if (e.action === 'finish') b.finishedAtMs = at;
        break;
      case 'resume':
        requireCondition(b && b.state === 'paused' && activeBooking === null, 'cannot resume booking');
        b.state = 'working'; b.activeSinceMs = at; activeBooking = e.bookingId;
        break;
      case 'correct':
        requireCondition(b && b.state === 'finished', 'only finished booking may be corrected');
        requireCondition(typeof e.reason === 'string' && e.reason.trim().length > 0 &&
          e.reason.length <= 1000, 'correction reason required');
        b.intervals = correctedIntervals(e.intervals, b.finishedAtMs!);
        // Corrections never change the original lifecycle, and may not claim
        // time after finish. The append-only event stream preserves old evidence.
        validateNoOverlap(bookings.values());
        b.corrections++;
        break;
      default:
        throw new Error('unknown work action');
    }
    ids.add(e.id);
    lastRecordedAt = at;
    revision++;
  }
  // Corrections cannot extend beyond their historical finish; normal actions
  // are chronological and permit only one active booking.
  validateNoOverlap(bookings.values());
  const rows = [...bookings.values()].map(b => ({
    ...b, intervals: b.intervals.map(i => ({ ...i })),
    recordedClosedMs: b.intervals.reduce((sum, i) => sum + i.endMs - i.startMs, 0),
  }));
  return {
    stationId, employeeId, revision, activeBooking,
    bookings: rows,
    // Includes explicitly closed segments on paused/open bookings; never extends
    // an open segment to the present or treats elapsed time as verified work.
    recordedClosedMs: rows.reduce((sum,b) => sum + b.recordedClosedMs, 0),
  };
}
