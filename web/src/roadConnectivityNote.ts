// P12-03: a user observation, never a measurement of actual network coverage.
export type SignalObservation = 'weak' | 'none' | 'restored';
export type NoteScope = Readonly<{ accountId: string; orderId: string }>;
export type ConnectivityNote = Readonly<{
  schema: 1; id: string; accountId: string; orderId: string;
  observation: SignalObservation; source: 'user_report'; observedAt: string;
}>;
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function validScope(scope: NoteScope): boolean {
  return typeof scope?.accountId === 'string' && uuid.test(scope.accountId)
    && typeof scope?.orderId === 'string' && uuid.test(scope.orderId);
}
export function scopeKey(scope: NoteScope): string {
  if (!validScope(scope)) throw new Error('Invalid note scope');
  return scope.accountId + ':' + scope.orderId;
}
function validDate(value: unknown): value is string {
  if (typeof value !== 'string' || value.length !== 24) return false;
  const time = Date.parse(value);
  return Number.isFinite(time) && new Date(time).toISOString() === value;
}
function validObservation(value: unknown): value is SignalObservation {
  return value === 'weak' || value === 'none' || value === 'restored';
}
export function parseNote(raw: unknown, scope: NoteScope): ConnectivityNote | null {
  if (!validScope(scope) || !raw || typeof raw !== 'object') return null;
  const v = raw as Record<string, unknown>;
  if (Object.keys(v).length !== 7 || v.schema !== 1 || typeof v.id !== 'string'
      || !uuid.test(v.id) || v.accountId !== scope.accountId || v.orderId !== scope.orderId
      || v.source !== 'user_report' || !validObservation(v.observation)
      || !validDate(v.observedAt)) return null;
  return { schema: 1, id: v.id, accountId: scope.accountId, orderId: scope.orderId,
    observation: v.observation, source: 'user_report', observedAt: v.observedAt };
}
export function createNote(scope: NoteScope, observation: SignalObservation, id: string,
  observedAt: string): ConnectivityNote {
  const note = parseNote({ schema: 1, ...scope, observation, id, observedAt,
    source: 'user_report' }, scope);
  if (!note) throw new Error('Invalid note');
  return note;
}
export function sameNote(a: ConnectivityNote, b: ConnectivityNote): boolean {
  return a.id === b.id && a.accountId === b.accountId && a.orderId === b.orderId
    && a.observation === b.observation && a.observedAt === b.observedAt
    && a.source === b.source && a.schema === b.schema;
}
/** Only the server's committed receipt for this exact immutable note is an ack.
 * The server must issue this after transaction commit and live authorization. */
export function confirmsNote(raw: unknown, note: ConnectivityNote): boolean {
  if (!raw || typeof raw !== 'object') return false;
  const v = raw as Record<string, unknown>;
  if (v.status !== 'recorded' || !validDate(v.recordedAt)) return false;
  const echo = parseNote(v.note, note);
  return !!echo && sameNote(echo, note);
}
export function canTransmit(note: ConnectivityNote, nowMs: number, maxAgeMs: number): boolean {
  if (!Number.isSafeInteger(nowMs) || !Number.isSafeInteger(maxAgeMs) || maxAgeMs <= 0) return false;
  const age = nowMs - Date.parse(note.observedAt);
  return Number.isFinite(age) && age >= 0 && age <= maxAgeMs;
}
