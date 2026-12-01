/** Conditional night repair agreement; never an opening-hours or booking override. */
export type NightParty = 'customer' | 'station';
export type NightBinding = {
  bookingId: string; centerId: string; bookingRevision: string; scheduleRevision: string;
};
export type NightPolicy = { startMinute: number; endMinute: number; maxDurationMinutes: number };
export type NightAgreement = NightBinding & {
  revision: number; proposedBy: NightParty; startMs: number; endMs: number;
  expiresMs: number; proposedAtMs: number; acceptedAtMs: number | null;
  withdrawnAtMs: number | null; withdrawnBy: NightParty | null;
};
export type NightState = 'pending' | 'confirmed' | 'expired' | 'withdrawn' | 'stale' | 'elapsed';

const minute = 60_000;
const day = 1440 * minute;
const moscowOffset = 180 * minute;
const validMs = (v: number) => Number.isSafeInteger(v) && v >= 0 && v <= 8_640_000_000_000_000;
const party = (v: NightParty) => v === 'customer' || v === 'station';
const sameBinding = (a: NightBinding, b: NightBinding) =>
  a.bookingId === b.bookingId && a.centerId === b.centerId &&
  a.bookingRevision === b.bookingRevision && a.scheduleRevision === b.scheduleRevision;

function requireValid(condition: boolean, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

/** For the existing SPb/LO region only; not a generic time-zone conversion. */
export function moscowLocalMinute(value: string): number {
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(value);
  requireValid(!!match, 'invalid_local_time');
  const [,y,m,d,h,mi] = match;
  const iso = `${y}-${m}-${d}T${h}:${mi}:00.000Z`;
  const utc = Date.parse(iso);
  requireValid(Number.isFinite(utc) && new Date(utc).toISOString() === iso, 'invalid_local_time');
  const result = utc - moscowOffset;
  requireValid(validMs(result), 'invalid_local_time');
  return result;
}

export function nightWindowContains(start: number, end: number, policy: NightPolicy): boolean {
  const {startMinute, endMinute, maxDurationMinutes} = policy;
  if (![startMinute,endMinute,maxDurationMinutes].every(Number.isSafeInteger) ||
      startMinute < 0 || startMinute >= 1440 || endMinute < 0 || endMinute >= startMinute ||
      maxDurationMinutes <= 0 || maxDurationMinutes > 1440 ||
      !validMs(start) || !validMs(end) || start % minute !== 0 || end % minute !== 0 ||
      end <= start || end - start > maxDurationMinutes * minute) return false;
  const localStart = start + moscowOffset;
  const localMidnight = Math.floor(localStart / day) * day;
  const localEnd = end + moscowOffset;
  // The slot must fit entirely inside one overnight window, including midnight.
  return [localMidnight-day,localMidnight].some(midnight =>
    localStart >= midnight + startMinute * minute &&
    localEnd <= midnight + day + endMinute * minute);
}

export function nightState(value: NightAgreement, live: NightBinding, now: number): NightState {
  requireValid(validMs(now), 'invalid_server_clock');
  if (value.withdrawnAtMs !== null) return 'withdrawn';
  if (!sameBinding(value, live)) return 'stale';
  if (value.acceptedAtMs !== null) return now >= value.endMs ? 'elapsed' : 'confirmed';
  return now >= value.expiresMs || now >= value.startMs ? 'expired' : 'pending';
}

export function proposeNight(
  live: NightBinding, prior: NightAgreement | null, by: NightParty, expectedRevision: number,
  input: {startLocal: string; endLocal: string; expiresMs: number},
  policy: NightPolicy, now: number,
): NightAgreement {
  requireValid(party(by) && validMs(now), 'invalid_actor_or_clock');
  requireValid(Object.values(live).every(x => typeof x === 'string' && x.length > 0), 'invalid_booking_binding');
  requireValid(Number.isSafeInteger(expectedRevision) && expectedRevision >= 0 &&
    expectedRevision < Number.MAX_SAFE_INTEGER && expectedRevision === (prior?.revision ?? 0), 'revision_conflict');
  if (prior) {
    requireValid(prior.bookingId === live.bookingId && prior.centerId === live.centerId, 'binding_conflict');
    const state = nightState(prior, live, now);
    requireValid(state !== 'confirmed', 'withdraw_confirmed_before_replacing');
  }
  const startMs = moscowLocalMinute(input.startLocal);
  const endMs = moscowLocalMinute(input.endLocal);
  requireValid(nightWindowContains(startMs,endMs,policy), 'outside_night_window');
  requireValid(validMs(input.expiresMs) && now < input.expiresMs && input.expiresMs <= startMs, 'invalid_expiry');
  return {...live, revision: expectedRevision+1, proposedBy: by, startMs,endMs,
    expiresMs:input.expiresMs, proposedAtMs:now, acceptedAtMs:null, withdrawnAtMs:null, withdrawnBy:null};
}

export function decideNight(
  prior: NightAgreement, live: NightBinding, by: NightParty, expectedRevision: number,
  decision: 'accept' | 'withdraw', now: number,
): NightAgreement {
  requireValid(party(by) && validMs(now), 'invalid_actor_or_clock');
  requireValid(prior.revision === expectedRevision && Number.isSafeInteger(expectedRevision) &&
    expectedRevision < Number.MAX_SAFE_INTEGER, 'revision_conflict');
  const state = nightState(prior,live,now);
  if (decision === 'accept') {
    requireValid(state === 'pending' && by !== prior.proposedBy, 'acceptance_not_allowed');
    return {...prior,revision:prior.revision+1,acceptedAtMs:now};
  }
  requireValid(decision === 'withdraw' && (state === 'pending' || state === 'confirmed'), 'withdrawal_not_allowed');
  return {...prior,revision:prior.revision+1,withdrawnAtMs:now,withdrawnBy:by};
}
