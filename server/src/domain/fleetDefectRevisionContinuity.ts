import { z } from 'zod';
import type { DefectSheetRevision } from './fleetDefectSheet.ts';
import { projectUnresolvedDefects, DefectControlError,
  type DefectControlScope, type DefectControlRow } from './fleetUnresolvedDefectProjection.ts';

const id = z.string().regex(/^[A-Za-z0-9_-]{1,100}$/);
const instant = z.string().datetime({offset:true});
const revision = z.number().int().min(1).max(10000);
const reference = z.object({revision, defectId:id}).strict();
const linkSchema = z.object({
  organizationId:id, ownerId:id, vehicleId:id, sheetId:id,
  from:reference, to:reference, evidenceId:id, verifiedBy:id, verifiedAt:instant,
}).strict();
type Ref = z.infer<typeof reference>;
type Occurrence = Readonly<{ref:Ref; confirmedAt:string; row:DefectControlRow}>;
type RevisionHistory = Readonly<{
  sheet:DefectSheetRevision;
  followup?:Readonly<{complete:boolean; events:readonly unknown[]}>;
}>;
export type DefectContinuityGroup = Readonly<{
  root:Ref; latest:Ref; occurrences:readonly Occurrence[];
  status:DefectControlRow['status']; historyComplete:boolean;
  earliestPendingDueAt:string|null; omittedFromLatestConfirmed:boolean;
}>;
const key = (r:Ref) => r.revision + ':' + r.defectId;
const deny = (message:string):never => {throw new DefectControlError(message);};

// Trusted input only: the provider must independently authorize the whole
// historical sheet, event streams and each explicit equivalence link.
// This projection cannot grant permissions or establish factual equivalence.
export function projectDefectRevisionContinuity(input:{
  access:DefectControlScope; sheetId:string; expectedHead:number;
  revisionsComplete:boolean; linksComplete:boolean;
  revisions:readonly RevisionHistory[]; links:readonly unknown[]; now:string;
}) {
  const {access} = input;
  id.parse(access.organizationId); id.parse(access.ownerId); id.parse(access.vehicleId);
  id.parse(input.sheetId);
  if (access.canRead !== true) deny('forbidden');
  const head = revision.parse(input.expectedHead);
  const now = Date.parse(instant.parse(input.now));
  if (input.revisionsComplete !== true || input.linksComplete !== true)
    deny('continuity_inventory_incomplete');
  // Fail closed rather than truncate old unresolved defects. A future
  // cursor/summary protocol must prove complete coverage for larger histories.
  if (head > 100 || input.revisions.length !== head || input.links.length > 2000)
    deny('continuity_bound_or_gap');
  const entries = [...input.revisions].sort((a,b)=>a.sheet.revision-b.sheet.revision);
  const occurrences = new Map<string,Occurrence>();
  let lastChanged = -Infinity, latestConfirmed:number|null = null, eventTotal = 0;
  let previous:DefectSheetRevision|undefined;
  let allFollowupComplete = true;
  for (const [i,entry] of entries.entries()) {
    const s = entry.sheet;
    if (s.sheetId !== input.sheetId || s.ownerId !== access.ownerId || s.vehicleId !== access.vehicleId)
      deny('foreign_sheet');
    if (s.revision !== i+1 || s.previousRevision !== (i===0?null:i))
      deny('revision_gap');
    const changed = Date.parse(instant.parse(s.changedAt));
    if (changed < lastChanged || changed > now) deny('revision_time');
    lastChanged = changed;
    if (s.status === 'draft') {
      if (s.confirmation !== null || entry.followup !== undefined) deny('draft_evidence');
    } else if (s.status === 'confirmed') {
      if (!previous || previous.status !== 'draft' || !s.confirmation ||
          Date.parse(instant.parse(s.confirmation.at)) !== changed ||
          JSON.stringify(s.observation) !== JSON.stringify(previous.observation))
        deny('confirmation_chain');
      latestConfirmed = s.revision;
      const history = entry.followup ?? {complete:false,events:[]};
      if (history.complete !== true) allFollowupComplete = false;
      eventTotal += history.events.length;
      if (eventTotal > 10000) deny('event_bound');
      const rows = projectUnresolvedDefects({access,sheet:s,history,now:input.now});
      for (const row of rows) {
        const ref = {revision:s.revision,defectId:row.defectId};
        occurrences.set(key(ref),{ref,row,confirmedAt:s.confirmation!.at});
        if (occurrences.size > 2000) deny('occurrence_bound');
      }
    } else deny('invalid_revision_status');
    previous = s;
  }
  const next = new Map<string,string>(), incoming = new Set<string>(), evidence = new Set<string>();
  for (const raw of input.links) {
    const l = linkSchema.parse(raw), from = key(l.from), to = key(l.to);
    const a=occurrences.get(from), b=occurrences.get(to);
    if (l.organizationId !== access.organizationId || l.ownerId !== access.ownerId ||
        l.vehicleId !== access.vehicleId || l.sheetId !== input.sheetId ||
        !a || !b || l.from.revision >= l.to.revision ||
        next.has(from) || incoming.has(to) || evidence.has(l.evidenceId))
      deny('invalid_continuity_link');
    const at = Date.parse(l.verifiedAt);
    if (at < Date.parse(b!.confirmedAt) || at > now) deny('link_time');
    next.set(from,to); incoming.add(to); evidence.add(l.evidenceId);
  }
  const groups:DefectContinuityGroup[] = [];
  for (const [k,start] of occurrences) {
    if (incoming.has(k)) continue;
    const chain:Occurrence[] = [start];
    let cursor = next.get(k);
    while (cursor !== undefined) {
      chain.push(occurrences.get(cursor)!); cursor = next.get(cursor);
    }
    const last=chain[chain.length-1]!;
    const pending=chain.filter(o=>o.row.status !== 'closure_confirmed');
    const complete=chain.every(o=>o.row.status !== 'history_unavailable');
    const due=pending.flatMap(o=>o.row.dueAt===null?[]:[o.row.dueAt])
      .sort((a,b)=>Date.parse(a)-Date.parse(b))[0]??null;
    // Linking is not repair evidence. A newer closure does not erase any
    // older unclosed or unknown occurrence; each needs exact evidence.
    const status:DefectControlRow['status'] = pending.length===0?'closure_confirmed':
      pending.some(o=>o.row.status==='overdue')?'overdue':
      !complete?'history_unavailable':'unresolved';
    groups.push({root:start.ref,latest:last.ref,occurrences:chain,status,
      historyComplete:complete,earliestPendingDueAt:due,
      omittedFromLatestConfirmed:last.ref.revision!==latestConfirmed});
  }
  return {scope:'single_sheet_history' as const,sheetId:input.sheetId,
    headRevision:head,latestConfirmedRevision:latestConfirmed,
    headIsDraft:previous?.status==='draft',historyComplete:allFollowupComplete && groups.every(g=>g.historyComplete),
    groups};
}
