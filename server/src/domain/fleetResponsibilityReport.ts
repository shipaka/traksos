import { z } from 'zod';

const id = z.string().min(1).max(128).refine(v=>v.trim()===v);
const instant = z.number().int().safe().nonnegative();
const metric = z.enum(['defect_reported','repair_confirmed','maintenance_confirmed','inspection_confirmed']);
const dimension = z.enum(['branch','mechanic']);
const period = z.object({fromMs:instant,toMs:instant}).strict()
  .refine(p=>p.toMs>p.fromMs&&p.toMs-p.fromMs<=366*86_400_000);
const assignment = z.object({organizationId:id,vehicleId:id,dimension,assigneeId:id,fromMs:instant,toMs:instant.nullable()})
  .strict().refine(a=>a.toMs===null||a.toMs>a.fromMs);
const event = z.object({organizationId:id,vehicleId:id,source:id,eventId:id,atMs:instant,metric,
  evidence:z.enum(['confirmed','unconfirmed'])}).strict();
const schema = z.object({
  organizationId:id,vehicleIds:z.array(id).max(10000),period,dimension,
  metrics:z.array(metric).min(1).max(4),
  coverage:z.enum(['partial','complete','unavailable']),
  assignments:z.array(assignment).max(50000),events:z.array(event).max(100000),
}).strict().refine(x=>new Set(x.vehicleIds).size===x.vehicleIds.length&&new Set(x.metrics).size===x.metrics.length);
export type ResponsibilityEvent=z.infer<typeof event>;
export type ResponsibilityAssignment=z.infer<typeof assignment>;
type Metric=z.infer<typeof metric>;
type Counts=Partial<Record<Metric,number>>;
const count=(c:Counts,k:Metric)=>{c[k]=(c[k]??0)+1;};

// Internal projection only. Scope and source completeness must be established
// by a trusted server adapter; not an HTTP input contract or an ACL decision.
export function fleetResponsibilityReport(raw:unknown) {
  const x=schema.parse(raw),allowed=new Set(x.vehicleIds),selected=new Set(x.metrics);
  const scope=(r:{organizationId:string;vehicleId:string})=>r.organizationId===x.organizationId&&allowed.has(r.vehicleId);
  // Never emit any identifiers or totals from a foreign scope.
  if(x.events.some(e=>!scope(e))||x.assignments.some(a=>!scope(a)))
    throw Error('responsibility report scope mismatch');
  const empty=():Counts=>Object.fromEntries(x.metrics.map(k=>[k,0]));
  const unavailable=()=>({dimension:x.dimension,period:x.period,coverage:'unavailable' as const,
    groups:[],unassigned:null,ambiguous:null,unconfirmed:null,conflictingEvents:null,observed:null});
  if(x.coverage==='unavailable')return unavailable();
  const byVehicle=new Map<string,ResponsibilityAssignment[]>();
  for(const a of x.assignments){
    if(a.dimension!==x.dimension||a.fromMs>=x.period.toMs||(a.toMs!==null&&a.toMs<=x.period.fromMs))continue;
    const rows=byVehicle.get(a.vehicleId)??[];rows.push(a);byVehicle.set(a.vehicleId,rows);
  }
  // An event identity must describe exactly one canonical technical occurrence,
  // even when a duplicate appears under a different vehicle or metric.
  const seen=new Map<string,{row:ResponsibilityEvent;fingerprint:string;conflict:boolean}>();
  for(const e of x.events){
    const key=JSON.stringify([e.source,e.eventId]);
    const fingerprint=JSON.stringify([e.vehicleId,e.atMs,e.metric,e.evidence]);
    const prior=seen.get(key);
    if(prior){if(prior.fingerprint!==fingerprint)prior.conflict=true;}
    else seen.set(key,{row:e,fingerprint,conflict:false});
  }
  const groups=new Map<string,Counts>(),unassigned=empty(),ambiguous=empty(),unconfirmed=empty(),observed=empty();
  let conflictingEvents=0;
  // Bound worst-case scan independently of row count. Never truncate and
  // present a partial projection as a valid complete report.
  let assignmentChecks=0;
  for(const item of seen.values()){
    const e=item.row;
    if(item.conflict){conflictingEvents++;continue;}
    if(e.atMs<x.period.fromMs||e.atMs>=x.period.toMs||!selected.has(e.metric))continue;
    if(e.evidence!=='confirmed'){count(unconfirmed,e.metric);continue;}
    const candidates=byVehicle.get(e.vehicleId)??[];
    assignmentChecks+=candidates.length;
    if(assignmentChecks>2_000_000)return unavailable();
    const matches=new Set(candidates.filter(a=>a.fromMs<=e.atMs&&(a.toMs===null||e.atMs<a.toMs)).map(a=>a.assigneeId));
    count(observed,e.metric);
    if(matches.size===0){count(unassigned,e.metric);continue;}
    if(matches.size!==1){count(ambiguous,e.metric);continue;}
    const groupId=matches.values().next().value as string;
    const counts=groups.get(groupId)??empty();count(counts,e.metric);groups.set(groupId,counts);
  }
  return {dimension:x.dimension,period:x.period,
    coverage:x.coverage==='complete'&&conflictingEvents===0?'complete' as const:'partial' as const,
    groups:[...groups].sort(([a],[b])=>a<b?-1:a>b?1:0).map(([groupId,counts])=>({groupId,counts})),
    unassigned,ambiguous,unconfirmed,conflictingEvents,observed};
}
