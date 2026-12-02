// P9-06: read-only evidence-based technical readiness, not permission to operate.
// All intervals are half-open [fromMs, toMs), UTC epoch milliseconds.
export type TimeWindow = { fromMs: number; toMs: number };
export type ReadinessEvidence = TimeWindow & {
  vehicleId: string;
  state: 'ready' | 'down';
  confirmed: boolean;
};
export type FleetMemberWindow = TimeWindow & { vehicleId: string };
export type ReadinessRow = {
  vehicleId: string;
  exposureMs: number;
  readyMs: number;
  downMs: number;
  unknownMs: number;
  conflictMs: number; // subset of unknownMs
  readinessPct: number | null;
  coveragePct: number | null;
};

function validWindow(w: TimeWindow): boolean {
  return Number.isSafeInteger(w.fromMs) && Number.isSafeInteger(w.toMs)
    && w.fromMs >= 0 && w.toMs > w.fromMs;
}
function checkedAdd(a: number, b: number): number {
  const n = a + b;
  if (!Number.isSafeInteger(n)) throw new RangeError('Fleet duration overflow');
  return n;
}
function ratio(n: number, d: number): number | null {
  return d === 0 ? null : Math.round(n / d * 10000) / 100;
}
function summarize(readyMs: number, downMs: number, unknownMs: number, conflictMs: number) {
  const knownMs = checkedAdd(readyMs, downMs);
  const exposureMs = checkedAdd(knownMs, unknownMs);
  return { exposureMs, readyMs, downMs, unknownMs, conflictMs,
    readinessPct: ratio(readyMs, knownMs), coveragePct: ratio(knownMs, exposureMs) };
}

/** Membership intervals define actual fleet exposure; never infer membership
 * from repair events. Caller MUST scope both inputs to the authorized company.
 * Unconfirmed observations cannot establish ready or down time.
 */
type SpanState='ready'|'down'|'unknown'|'conflict'|'outside_fleet';
export type ReadinessSpan=TimeWindow&{state:SpanState};
function calculateReadiness(
  period: TimeWindow,
  members: readonly FleetMemberWindow[],
  evidence: readonly ReadinessEvidence[],
  onSpan?: (vehicleId:string,span:ReadinessSpan)=>void,
) {
  if (!validWindow(period)) throw new RangeError('Invalid reporting period');
  type Event = { at: number; member: number; ready: number; down: number };
  const events = new Map<string, Event[]>();
  function add(w: FleetMemberWindow, kind: 'member' | 'ready' | 'down') {
    if (!w.vehicleId || !validWindow(w)) throw new RangeError('Invalid vehicle interval');
    const from = Math.max(period.fromMs, w.fromMs);
    const to = Math.min(period.toMs, w.toMs);
    if (from >= to) return;
    let list = events.get(w.vehicleId);
    if (!list) { list = []; events.set(w.vehicleId, list); }
    for (const [at, delta] of [[from, 1], [to, -1]] as const) {
      const e: Event = { at, member: 0, ready: 0, down: 0 };
      e[kind] = delta;
      list.push(e);
    }
  }
  for (const member of members) add(member, 'member');
  for (const item of evidence) {
    if (!item.vehicleId || !validWindow(item)) throw new RangeError('Invalid evidence interval');
    if (item.state !== 'ready' && item.state !== 'down') throw new RangeError('Invalid readiness state');
    if (item.confirmed === true && events.has(item.vehicleId)) add(item, item.state);
  }
  const rows: ReadinessRow[] = [];
  let totalReady = 0, totalDown = 0, totalUnknown = 0, totalConflict = 0;
  for (const [vehicleId, list] of events) {
    list.sort((a, b) => a.at - b.at);
    let member = 0, ready = 0, down = 0;
    let readyMs = 0, downMs = 0, unknownMs = 0, conflictMs = 0;
    let previous = period.fromMs;
    for (const event of list) {
      const duration = event.at - previous;
      if(duration>0&&onSpan)onSpan(vehicleId,{fromMs:previous,toMs:event.at,state:member===0?'outside_fleet':
        ready>0&&down===0?'ready':down>0&&ready===0?'down':ready>0&&down>0?'conflict':'unknown'});
      if (member > 0) {
        if (ready > 0 && down === 0) readyMs += duration;
        else if (down > 0 && ready === 0) downMs += duration;
        else {
          unknownMs += duration;
          if (ready > 0 && down > 0) conflictMs += duration;
        }
      }
      member += event.member;
      ready += event.ready;
      down += event.down;
      previous = event.at;
    }
    if(previous<period.toMs&&onSpan)onSpan(vehicleId,{fromMs:previous,toMs:period.toMs,state:'outside_fleet'});
    const row = { vehicleId, ...summarize(readyMs, downMs, unknownMs, conflictMs) };
    if (row.exposureMs === 0) continue;
    rows.push(row);
    totalReady = checkedAdd(totalReady, readyMs);
    totalDown = checkedAdd(totalDown, downMs);
    totalUnknown = checkedAdd(totalUnknown, unknownMs);
    totalConflict = checkedAdd(totalConflict, conflictMs);
  }
  rows.sort((a, b) => a.vehicleId < b.vehicleId ? -1 : a.vehicleId > b.vehicleId ? 1 : 0);
  return { period: { ...period }, vehicleCount: rows.length, rows,
    ...summarize(totalReady, totalDown, totalUnknown, totalConflict) };
}

export function fleetTechnicalReadiness(period:TimeWindow,members:readonly FleetMemberWindow[],evidence:readonly ReadinessEvidence[]){
  return calculateReadiness(period,members,evidence);
}
// Single-vehicle history uses EXACTLY the same sweep as the aggregate.
// Adjacent identical spans are coalesced; conflicts are a subset of unknown.
export function fleetVehicleReadinessTimeline(vehicleId:string,period:TimeWindow,
  members:readonly FleetMemberWindow[],evidence:readonly ReadinessEvidence[]){
  if(!vehicleId||members.some(m=>m.vehicleId!==vehicleId)||evidence.some(e=>e.vehicleId!==vehicleId))
    throw new RangeError('Invalid vehicle timeline scope');
  const spans:ReadinessSpan[]=[];
  const report=calculateReadiness(period,members,evidence,(_id,s)=>{
    const last=spans[spans.length-1];
    if(last&&last.toMs===s.fromMs&&last.state===s.state)last.toMs=s.toMs;
    else spans.push({...s});
  });
  if(!spans.length)spans.push({...period,state:'outside_fleet'});
  return {vehicleId,period:{...period},spans,summary:{
    exposureMs:report.exposureMs,readyMs:report.readyMs,downMs:report.downMs,unknownMs:report.unknownMs,
    conflictMs:report.conflictMs,readinessPct:report.readinessPct,coveragePct:report.coveragePct},
    roadworthinessAssessed:false as const};
}
