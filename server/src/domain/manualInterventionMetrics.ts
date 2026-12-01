// P12-17: advisory projection only. No writes, retries, or inferred automation success.
export const operationKinds = ['order','payment','document','integration','support','other'] as const;
export const interventionReasons = ['technical_failure','uncertain_status','data_correction','manual_review','exception','other','unknown'] as const;
export const interventionResults = ['resolved','unresolved','escalated','unknown'] as const;
export type OperationKind = typeof operationKinds[number];
export type InterventionReason = typeof interventionReasons[number];
export type InterventionResult = typeof interventionResults[number];
export interface OperationObservation {
  source: string;
  operationId: string;
  kind: OperationKind;
  startedAtMs: number;
}
export interface InterventionObservation {
  source: string;
  operationId: string;
  eventId: string;
  occurredAtMs: number;
  reason: InterventionReason;
  result: InterventionResult;
  // Actual measured staff time only, not elapsed operation duration.
  measuredMinutes: number | null;
}
export interface InterventionSnapshot {
  fromMs: number;
  toMs: number;
  // Sources/ACL must be independently verified by the caller in the same scope.
  operationCoverage: 'complete'|'partial'|'unavailable';
  eventCoverage: 'complete'|'partial'|'unavailable';
  operations: readonly OperationObservation[];
  interventions: readonly InterventionObservation[];
}
type CountRecord<T extends string> = Record<T, number>;
export interface InterventionMetrics {
  coverage: 'complete'|'partial'|'unavailable'|'invalid';
  observedOperations: number | null;
  observedIntervenedOperations: number | null;
  observedInterventions: number | null;
  observedRepeatedOperations: number | null;
  // Null for incomplete snapshots and zero denominator.
  interventionRateBps: number | null;
  measuredTotalMinutes: number | null;
  unknownDurationEvents: number | null;
  byKind: Record<OperationKind,{operations:number;intervened:number;events:number}> | null;
  byReason: CountRecord<InterventionReason> | null;
  byResult: CountRecord<InterventionResult> | null;
}
const MAX_ROWS = 100_000;
const MAX_MINUTES = 24 * 60; // Bounds are provisional, not staffing policy.
const key = (source:string,id:string) => JSON.stringify([source,id]);
const validId = (x:unknown): x is string => typeof x === 'string' && x.length > 0 && x.length <= 160 && x.trim() === x && !/[\u0000-\u001f\u007f]/u.test(x);
const epoch = (x:unknown): x is number => typeof x === 'number' && Number.isSafeInteger(x) && x >= 0 && x <= 8_640_000_000_000_000;
const member = <T extends string>(values:readonly T[],x:unknown): x is T => typeof x==='string' && (values as readonly string[]).includes(x);
const coverageValues = ['complete','partial','unavailable'] as const;
function empty(coverage:InterventionMetrics['coverage']):InterventionMetrics {
  return {coverage,observedOperations:null,observedIntervenedOperations:null,observedInterventions:null,observedRepeatedOperations:null,
    interventionRateBps:null,measuredTotalMinutes:null,unknownDurationEvents:null,byKind:null,byReason:null,byResult:null};
}
function counts<T extends string>(values:readonly T[]):CountRecord<T>{
  return Object.fromEntries(values.map(v=>[v,0])) as CountRecord<T>;
}
export function summarizeManualInterventions(s:InterventionSnapshot):InterventionMetrics{
  if (!s || !epoch(s.fromMs) || !epoch(s.toMs) || s.fromMs>=s.toMs ||
      !member(coverageValues,s.operationCoverage) || !member(coverageValues,s.eventCoverage) ||
      !Array.isArray(s.operations) || !Array.isArray(s.interventions) ||
      s.operations.length>MAX_ROWS || s.interventions.length>MAX_ROWS) return empty('invalid');
  // Never show misleading zeroes for an unavailable source.
  if(s.operationCoverage==='unavailable'||s.eventCoverage==='unavailable') return empty('unavailable');
  const ops=new Map<string,OperationObservation>();
  for(const o of s.operations){
    if(!o || !validId(o.source)||!validId(o.operationId)||!member(operationKinds,o.kind)||
       !epoch(o.startedAtMs)||o.startedAtMs<s.fromMs||o.startedAtMs>=s.toMs) return empty('invalid');
    const k=key(o.source,o.operationId), previous=ops.get(k);
    if(previous && (previous.kind!==o.kind || previous.startedAtMs!==o.startedAtMs)) return empty('invalid');
    if(!previous) ops.set(k,o);
  }
  const events=new Map<string,InterventionObservation>();
  let orphan=false;
  for(const e of s.interventions){
    if(!e||!validId(e.source)||!validId(e.operationId)||!validId(e.eventId)||
       !epoch(e.occurredAtMs)||e.occurredAtMs<s.fromMs||e.occurredAtMs>=s.toMs||
       !member(interventionReasons,e.reason)||!member(interventionResults,e.result)||
       !(e.measuredMinutes===null||(Number.isInteger(e.measuredMinutes)&&e.measuredMinutes>=0&&e.measuredMinutes<=MAX_MINUTES))) return empty('invalid');
    const k=key(e.source,e.eventId), prev=events.get(k);
    if(prev){
      if(prev.operationId!==e.operationId||prev.occurredAtMs!==e.occurredAtMs||prev.reason!==e.reason||
        prev.result!==e.result||prev.measuredMinutes!==e.measuredMinutes) return empty('invalid');
      continue;
    }
    const o=ops.get(key(e.source,e.operationId));
    if(o && e.occurredAtMs<o.startedAtMs) return empty('invalid');
    if(!o) orphan=true;
    events.set(k,e);
  }
  // With complete denominator, orphan events indicate inconsistent source scope.
  if(orphan && s.operationCoverage==='complete') return empty('invalid');
  const coverage=s.operationCoverage==='complete'&&s.eventCoverage==='complete'?'complete':'partial';
  const byKind=Object.fromEntries(operationKinds.map(k=>[k,{operations:0,intervened:0,events:0}])) as NonNullable<InterventionMetrics['byKind']>;
  const byReason=counts(interventionReasons),byResult=counts(interventionResults);
  const eventCounts=new Map<string,number>();
  let total=0, measured=0,unknown=0,interventions=0;
  for(const o of ops.values()) byKind[o.kind].operations++;
  for(const e of events.values()){
    const k=key(e.source,e.operationId),o=ops.get(k);
    if(!o) continue; // Cannot attribute orphan events to the observed cohort.
    interventions++;
    eventCounts.set(k,(eventCounts.get(k)??0)+1);
    byKind[o.kind].events++;
    byReason[e.reason]++;
    byResult[e.result]++;
    if(e.measuredMinutes===null) unknown++;
    else { measured++; total+=e.measuredMinutes; }
  }
  let repeated=0;
  for(const [k,n] of eventCounts){
    byKind[ops.get(k)!.kind].intervened++;
    if(n>1) repeated++;
  }
  return {coverage,observedOperations:ops.size,observedIntervenedOperations:eventCounts.size,
    observedInterventions:interventions,observedRepeatedOperations:repeated,
    interventionRateBps:coverage==='complete'&&ops.size>0?Math.round(eventCounts.size*10_000/ops.size):null,
    measuredTotalMinutes:measured>0?total:interventions===0&&coverage==='complete'?0:null,
    unknownDurationEvents:unknown,byKind,byReason,byResult};
}
