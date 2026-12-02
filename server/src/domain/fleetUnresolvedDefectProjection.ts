import { z } from 'zod';
import type { DefectSheetRevision } from './fleetDefectSheet.ts';

const id = z.string().regex(/^[A-Za-z0-9_-]{1,100}$/);
const instant = z.string().datetime({ offset: true });
const reason = z.string().trim().min(1).max(1000);
const key = z.object({
  organizationId: id, ownerId: id, vehicleId: id, sheetId: id,
  revision: z.number().int().positive().max(10000), defectId: id,
}).strict();
const common = {
  scope: key, eventId: id, sequence: z.number().int().positive().max(10000),
  at: instant, actorId: id, reason,
};
const eventSchema = z.discriminatedUnion('kind', [
  z.object({ ...common, kind: z.literal('plan'), responsibleId: id, dueAt: instant }).strict(),
  z.object({ ...common, kind: z.literal('defer'), dueAt: instant }).strict(),
  z.object({ ...common, kind: z.literal('close'), evidenceId: id, reviewerId: id }).strict(),
  z.object({ ...common, kind: z.literal('reopen') }).strict(),
]);
export type DefectFollowupEvent = z.infer<typeof eventSchema>;
export type DefectControlScope = Readonly<{
  organizationId: string; ownerId: string; vehicleId: string; canRead: boolean;
}>;
export type DefectControlRow = Readonly<{
  defectId: string; component: string; description: string;
  status: 'unresolved' | 'overdue' | 'closure_confirmed' | 'history_unavailable';
  responsibleId: string | null; dueAt: string | null;
  lastReason: string | null; closureEvidenceId: string | null;
  history: readonly DefectFollowupEvent[];
}>;
export class DefectControlError extends Error {}

// The server adapter must obtain scope, the exact confirmed sheet and the
// complete independently authorized event stream under one canonical read fence.
// Neither complete nor a closure evidence ID is a client-provided assertion.
export function projectUnresolvedDefects(input: {
  access: DefectControlScope; sheet: DefectSheetRevision;
  history: { complete: boolean; events: readonly unknown[] }; now: string;
}): readonly DefectControlRow[] {
  const { access, sheet, history } = input;
  const deny = (message: string): never => { throw new DefectControlError(message); };
  id.parse(access.organizationId); id.parse(access.ownerId); id.parse(access.vehicleId);
  if (access.canRead !== true || sheet.ownerId !== access.ownerId ||
      sheet.vehicleId !== access.vehicleId) deny('forbidden');
  const now = Date.parse(instant.parse(input.now));
  const confirmedAt = sheet.confirmation ? Date.parse(instant.parse(sheet.confirmation.at)) : NaN;
  if (sheet.status !== 'confirmed' || !Number.isFinite(confirmedAt) || confirmedAt > now ||
      sheet.observation.outcome === 'incomplete') deny('confirmed_revision_required');
  if (sheet.observation.defects.length > 100 || history.events.length > 2000)
    deny('history_bound');
  const defects = new Set(sheet.observation.defects.map(d => d.id));
  if (defects.size !== sheet.observation.defects.length) deny('duplicate_defect');
  const groups = new Map<string, DefectFollowupEvent[]>();
  const seen = new Set<string>();
  for (const raw of history.events) {
    const event = eventSchema.parse(raw);
    const s = event.scope;
    if (s.organizationId !== access.organizationId || s.ownerId !== sheet.ownerId ||
        s.vehicleId !== sheet.vehicleId || s.sheetId !== sheet.sheetId ||
        s.revision !== sheet.revision || !defects.has(s.defectId)) deny('foreign_event');
    const at = Date.parse(event.at);
    if (at < confirmedAt || at > now || seen.has(event.eventId)) deny('invalid_event');
    seen.add(event.eventId);
    const list = groups.get(s.defectId) ?? [];
    list.push(event); groups.set(s.defectId, list);
  }
  return sheet.observation.defects.map(defect => {
    const events = (groups.get(defect.id) ?? []).sort((a, b) => a.sequence - b.sequence);
    const base = { defectId: defect.id, component: defect.component, description: defect.description };
    if (history.complete !== true) return { ...base, status: 'history_unavailable',
      responsibleId: null, dueAt: null, lastReason: null, closureEvidenceId: null, history: [] };
    let responsibleId: string | null = null, dueAt: string | null = null;
    let closureEvidenceId: string | null = null, lastReason: string | null = null;
    let previousAt = confirmedAt;
    for (const [index, e] of events.entries()) {
      const at = Date.parse(e.at);
      if (e.sequence !== index + 1 || at < previousAt) deny('history_gap');
      previousAt = at;
      if (e.kind === 'reopen') {
        if (closureEvidenceId === null) deny('not_closed');
        closureEvidenceId = null; responsibleId = null; dueAt = null;
      } else {
        if (closureEvidenceId !== null) deny('closed_without_reopen');
        if (e.kind === 'close') {
          closureEvidenceId = e.evidenceId;
        } else {
          if (Date.parse(e.dueAt) < at) deny('invalid_deadline');
          if (e.kind === 'plan') responsibleId = e.responsibleId;
          if (responsibleId === null) deny('missing_responsible');
          dueAt = new Date(Date.parse(e.dueAt)).toISOString();
        }
      }
      lastReason = e.reason;
    }
    const status = closureEvidenceId !== null ? 'closure_confirmed' :
      dueAt !== null && Date.parse(dueAt) < now ? 'overdue' : 'unresolved';
    return { ...base, status, responsibleId, dueAt, lastReason, closureEvidenceId, history: events };
  });
}
