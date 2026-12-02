// P9-01: an advisory contact preference, never a dispatch or booking gate.
export type ContactWindow = Readonly<{ startUtc: string; endUtc: string; timeZone: string }>;
export type ContactPreference = Readonly<{ revision: number; requestId: string; window: ContactWindow | null }>;
type Change = { expectedRevision: number; requestId: string; window: unknown };
export type PreferenceError = 'invalid' | 'stale' | 'request_conflict' | 'urgent' | 'closed';
export type ChangeResult = { ok: true; value: ContactPreference; replay: boolean } | { ok: false; reason: PreferenceError };

function record(v: unknown): v is Record<string, unknown> {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}
// An explicit offset selects the intended instant even during a repeated DST hour.
// Round-trip local fields in the named zone to reject impossible dates, gap times,
// and offsets inconsistent with the chosen zone.
function instant(value: unknown, fmt: Intl.DateTimeFormat): number | null {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?:Z|[+-]\d{2}:\d{2})$/.test(value) || value.endsWith('-00:00')) return null;
  const ms = Date.parse(value);
  if (!Number.isFinite(ms)) return null;
  const p = Object.fromEntries(fmt.formatToParts(new Date(ms)).map(x => [x.type, x.value]));
  const local = p.year + '-' + p.month + '-' + p.day + 'T' + p.hour + ':' + p.minute;
  return local === value.slice(0, 16) ? ms : null;
}
export function normalizeContactWindow(input: unknown): ContactWindow | null {
  if (!record(input) || Object.keys(input).sort().join(',') !== 'end,start,timeZone') return null;
  const zone = input.timeZone;
  if (typeof zone !== 'string' || zone.length > 100 || !/^(?:UTC|[A-Za-z_]+(?:\/[A-Za-z0-9_+-]+)+)$/.test(zone)) return null;
  let fmt: Intl.DateTimeFormat;
  try {
    fmt = new Intl.DateTimeFormat('en-GB', { timeZone: zone, calendar: 'gregory', numberingSystem: 'latn', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  } catch { return null; }
  const start = instant(input.start, fmt), end = instant(input.end, fmt);
  if (start === null || end === null || start >= end) return null;
  return { startUtc: new Date(start).toISOString(), endUtc: new Date(end).toISOString(), timeZone: fmt.resolvedOptions().timeZone };
}
function equal(a: ContactWindow | null, b: ContactWindow | null): boolean {
  return a === null || b === null ? a === b : a.startUtc === b.startUtc && a.endUtc === b.endUtc && a.timeZone === b.timeZone;
}
// Caller must supply the live server-owned order classification and authorization.
// The latest revision replay is supported here; durable historical request-key
// replay and atomic version checks remain the responsibility of the writer.
export function changeContactPreference(current: ContactPreference | null, change: Change,
  context: { isUrgent: boolean; editable: boolean; nowMs: number }): ChangeResult {
  if (context.isUrgent !== false) return { ok: false, reason: 'urgent' };
  if (context.editable !== true) return { ok: false, reason: 'closed' };
  if (!record(change) || !Number.isSafeInteger(change.expectedRevision) || change.expectedRevision < 0 ||
      typeof change.requestId !== 'string' || !/^[A-Za-z0-9._:-]{8,100}$/.test(change.requestId) ||
      !Number.isFinite(context.nowMs)) return { ok: false, reason: 'invalid' };
  const window = change.window === null ? null : normalizeContactWindow(change.window);
  if (change.window !== null && window === null) return { ok: false, reason: 'invalid' };
  if (current?.requestId === change.requestId) {
    if (change.expectedRevision === current.revision - 1 && equal(current.window, window))
      return { ok: true, value: current, replay: true };
    return { ok: false, reason: 'request_conflict' };
  }
  const version = current?.revision ?? 0;
  if (change.expectedRevision !== version) return { ok: false, reason: 'stale' };
  if (!Number.isSafeInteger(version + 1) || (window && Date.parse(window.endUtc) <= context.nowMs))
    return { ok: false, reason: 'invalid' };
  return { ok: true, value: { revision: version + 1, requestId: change.requestId, window }, replay: false };
}
export type ContactAdvice =
  | { kind: 'urgent' | 'none' | 'expired'; advisoryOnly: true }
  | { kind: 'upcoming' | 'within'; advisoryOnly: true; window: ContactWindow };
export function contactAdvice(isUrgent: boolean, current: ContactPreference | null, nowMs: number): ContactAdvice {
  if (isUrgent !== false) return { kind: 'urgent', advisoryOnly: true };
  const window = current?.window;
  if (!window || !Number.isFinite(nowMs)) return { kind: 'none', advisoryOnly: true };
  const start = Date.parse(window.startUtc), end = Date.parse(window.endUtc);
  if (!Number.isFinite(start) || !Number.isFinite(end) || start >= end) return { kind: 'none', advisoryOnly: true };
  if (nowMs >= end) return { kind: 'expired', advisoryOnly: true };
  return { kind: nowMs < start ? 'upcoming' : 'within', advisoryOnly: true, window };
}
