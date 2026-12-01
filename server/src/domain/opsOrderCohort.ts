// Creation cohort of retained roadside orders, current status at observation.
export const absenceReasons=['not_connected','temporarily_unavailable','no_response','offers_withdrawn','unknown'] as const;
type Reason=typeof absenceReasons[number];
const services=['electric','diag','air','autonomy','tyre','hydraulics','tow','consult','ecu'] as const;
const regions:Record<string,readonly string[]>={spb:['spb'],lo:['kad30','gat','tos','vyb','lug','kir','ust']};
export type CohortOrder={id:string;service:string;region:string|null;zone:string|null;hour:number;night:boolean;
  status:string;hadAbsence:boolean;acceptedAfterAbsence:boolean;currentReason:string|null;
  dispatchStarted:boolean;currentlyWaiting:boolean};
const empty=()=>({total:0,completed:0,currentNoPerformer:0,cancelled:0,other:0,
  hadRecordedAbsence:0,acceptedAfterRecordedAbsence:0,waitingNow:0,dispatched:0,
  absence:Object.fromEntries(absenceReasons.map(k=>[k,0])) as Record<Reason,number>});
type Counts=ReturnType<typeof empty>;
function add(b:Counts,r:CohortOrder){
  b.total++;if(r.status==='completed')b.completed++;else if(r.status==='no_performer'){
    b.currentNoPerformer++;
    const reason=absenceReasons.includes(r.currentReason as Reason)?r.currentReason as Reason:'unknown';
    b.absence[reason]++;
  }else if(r.status==='cancelled')b.cancelled++;else b.other++;
  if(r.hadAbsence)b.hadRecordedAbsence++;
  if(r.hadAbsence&&r.acceptedAfterAbsence)b.acceptedAfterRecordedAbsence++;
  if(r.currentlyWaiting&&r.status==='searching')b.waitingNow++;
  if(r.dispatchStarted)b.dispatched++;
}
const unknown=(reason:string)=>({status:'unknown' as const,reason,summary:null,byService:[],byHour:[],byZone:[]});
export function projectOrderCohort(rows:readonly CohortOrder[],truncated:boolean){
  if(truncated||rows.length>10000)return unknown('cohort_limit');
  const ids=new Set<string>(),summary=empty(),byService=new Map<string,Counts>(),byZone=new Map<string,Counts>();
  const byHour=Array.from({length:24},(_,hour)=>({hour,...empty()}));
  let unknownZone=0,unknownService=0;
  const group=(m:Map<string,Counts>,k:string)=>{let b=m.get(k);if(!b){b=empty();m.set(k,b);}return b;};
  for(const r of rows){
    if(!r||typeof r.id!=='string'||!r.id||ids.has(r.id)||!Number.isInteger(r.hour)||r.hour<0||r.hour>23||
      typeof r.status!=='string'||!r.status||[r.night,r.hadAbsence,r.acceptedAfterAbsence,r.dispatchStarted,r.currentlyWaiting].some(x=>typeof x!=='boolean')||
      (r.acceptedAfterAbsence&&!r.hadAbsence))return unknown('invalid_evidence');
    ids.add(r.id);
    const service=services.includes(r.service as typeof services[number])?r.service:'unknown';
    if(service==='unknown')unknownService++;
    const zone=r.region&&r.zone&&Object.hasOwn(regions,r.region)&&regions[r.region].includes(r.zone)?r.region+':'+r.zone:'unknown';
    if(zone==='unknown')unknownZone++;
    add(summary,r);add(group(byService,service),r);add(byHour[r.hour],r);
    add(group(byZone,JSON.stringify([service,zone,r.night])),r);
  }
  return {status:'observed' as const,summary,byHour,byService:[...byService].map(([service,b])=>({service,...b})),
    byZone:[...byZone].map(([k,b])=>{const [service,zone,night]=JSON.parse(k) as [string,string,boolean];return {service,zone,night,...b};}),
    unknownZone,unknownService,coverage:'retained_creation_cohort_current_state' as const,
    historicalTestProvenanceConfirmed:false as const,regionalShortageConfirmed:false as const,
    guestDemandMeasured:false as const,automaticCampaign:false as const};
}
