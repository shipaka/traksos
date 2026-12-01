import {fleetTechnicalReadiness,fleetVehicleReadinessTimeline,type FleetMemberWindow,type ReadinessEvidence,type TimeWindow} from './fleetTechnicalReadiness.ts';
export type DowntimeObservation=ReadinessEvidence&{observationId:string;sourceRef:string};
export type VerifiedCause={vehicleId:string;observationId:string;sourceRef:string;causeKey:string;causeLabel:string;verificationRef:string};
export type DowntimeCauseInput={organizationId:string;period:TimeWindow;members:readonly FleetMemberWindow[];
  evidence:readonly DowntimeObservation[];causes:readonly VerifiedCause[];causeCoverageComplete:boolean};
const text=(v:unknown,n=200):v is string=>typeof v==='string'&&!!v.trim()&&v.length<=n;
const key=(vehicle:string,observation:string)=>JSON.stringify([vehicle,observation]);
const fail=():never=>{throw Error('invalid_downtime_cause_snapshot');};
const add=(a:number,b:number)=>{const n=a+b;if(!Number.isSafeInteger(n)||n<0)fail();return n;};
type Boundary={at:number;cause:string|null;delta:number};
// Attribute only spans the canonical readiness sweep classified as DOWN.
// Same confirmed cause across overlapping evidence is counted once.
// Different causes, or unclassified evidence competing with a known cause,
// remain explicit ambiguity; no forced primary cause or fractional split.
export function summarizeFleetDowntimeCauses(input:DowntimeCauseInput){
  const {organizationId,period,members,evidence,causes,causeCoverageComplete}=input;
  if(!text(organizationId)||typeof causeCoverageComplete!=='boolean'||members.length>50000||evidence.length>100000||causes.length>100000)fail();
  const report=fleetTechnicalReadiness(period,members,evidence);
  const observations=new Map<string,DowntimeObservation>(),verified=new Map<string,VerifiedCause>(),labels=new Map<string,string>();
  const memberByVehicle=new Map<string,FleetMemberWindow[]>(),evidenceByVehicle=new Map<string,DowntimeObservation[]>();
  for(const m of members){const a=memberByVehicle.get(m.vehicleId)??[];a.push(m);memberByVehicle.set(m.vehicleId,a);}
  for(const o of evidence){
    const k=key(o.vehicleId,o.observationId);
    if(!text(o.observationId)||!text(o.sourceRef)||observations.has(k)||!memberByVehicle.has(o.vehicleId)||typeof o.confirmed!=='boolean')fail();
    observations.set(k,o);const a=evidenceByVehicle.get(o.vehicleId)??[];a.push(o);evidenceByVehicle.set(o.vehicleId,a);
  }
  for(const c of causes){
    const k=key(c.vehicleId,c.observationId),o=observations.get(k);
    if(!o||!o.confirmed||o.state!=='down'||c.sourceRef!==o.sourceRef||verified.has(k)||
      !text(c.causeKey,120)||!text(c.causeLabel)||!text(c.verificationRef)||
      (labels.has(c.causeKey)&&labels.get(c.causeKey)!==c.causeLabel))fail();
    labels.set(c.causeKey,c.causeLabel);verified.set(k,c);
  }
  const totals=new Map<string,{durationMs:number;vehicles:Set<string>}>();
  let unclassifiedMs=0,ambiguousMs=0,attributedMs=0;
  for(const [vehicleId,cohort] of memberByVehicle){
    const obs=evidenceByVehicle.get(vehicleId)??[];
    const timeline=fleetVehicleReadinessTimeline(vehicleId,period,cohort,obs);
    const downs=timeline.spans.filter(s=>s.state==='down');
    if(!downs.length)continue;
    const boundaries:Boundary[]=[];
    for(const o of obs){
      if(o.state!=='down'||!o.confirmed)continue;
      const from=Math.max(period.fromMs,o.fromMs),to=Math.min(period.toMs,o.toMs);
      if(from>=to)continue;
      const cause=verified.get(key(vehicleId,o.observationId))?.causeKey??null;
      boundaries.push({at:from,cause,delta:1},{at:to,cause,delta:-1});
    }
    boundaries.sort((a,b)=>a.at-b.at);
    let pos=0,missing=0;
    const active=new Map<string,number>();
    function advance(at:number){
      while(pos<boundaries.length&&boundaries[pos].at<=at){
        const e=boundaries[pos++];
        if(e.cause===null)missing+=e.delta;
        else{
          const n=(active.get(e.cause)??0)+e.delta;
          if(n===0)active.delete(e.cause);else active.set(e.cause,n);
        }
      }
      if(missing<0||[...active.values()].some(n=>n<1))fail();
    }
    for(const s of downs){
      let at=s.fromMs;advance(at);
      while(at<s.toMs){
        const end=Math.min(s.toMs,boundaries[pos]?.at??s.toMs),duration=end-at;
        if(duration<=0)fail();
        if(active.size===0){
          if(missing===0)fail();
          unclassifiedMs=add(unclassifiedMs,duration);
        }else if(active.size>1||missing>0){
          ambiguousMs=add(ambiguousMs,duration);
        }else{
          const cause=active.keys().next().value as string;
          const total=totals.get(cause)??{durationMs:0,vehicles:new Set<string>()};
          total.durationMs=add(total.durationMs,duration);total.vehicles.add(vehicleId);totals.set(cause,total);
          attributedMs=add(attributedMs,duration);
        }
        at=end;advance(at);
      }
    }
  }
  if(add(add(attributedMs,unclassifiedMs),ambiguousMs)!==report.downMs)fail();
  const items=[...totals].map(([causeKey,t])=>({causeKey,causeLabel:labels.get(causeKey)!,durationMs:t.durationMs,affectedVehicles:t.vehicles.size}))
    .sort((a,b)=>b.durationMs-a.durationMs||a.causeKey.localeCompare(b.causeKey));
  return {organizationId,period:{...period},vehicleCount:report.vehicleCount,exposureMs:report.exposureMs,
    confirmedDownMs:report.downMs,unknownMs:report.unknownMs,conflictMs:report.conflictMs,
    attributedMs,unclassifiedMs,ambiguousMs,causeCoverageComplete,
    attributionPct:report.downMs===0?null:Math.round(attributedMs/report.downMs*10000)/100,
    items,diagnosisCreated:false as const,roadworthinessAssessed:false as const};
}
