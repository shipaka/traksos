const day=86_400_000;
export const phaseLabels={road:'Дорога',diagnosis:'Диагностика',repair:'Ремонт',waiting_parts:'Ожидание запчастей'} as const;
type Phase=keyof typeof phaseLabels;
type State='observed_partial'|'no_usable_evidence'|'unavailable';
type PhaseView={phase:Phase;state:State;durationMs:number|null;eventMs:number|null;reportedMs:number|null;
  expectedOrders:number|null;ordersWithUsableEvidence:number|null;ordersWithoutUsableEvidence:number|null};
export type WorkTimeView={phases:PhaseView[];activeObservedMs:number|null;waitingObservedMs:number|null;
  conflictMs:number;unclassifiedPeriodMs:number;incompleteObservations:number;excludedEstimates:number;
  onsiteCoverage:{arrivedOrders:number;ordersWithOnsiteReports:number;rejectedOnsiteReports:number}|null};
const obj=(x:unknown):x is Record<string,unknown>=>!!x&&typeof x==='object'&&!Array.isArray(x);
const nat=(x:unknown):x is number=>typeof x==='number'&&Number.isSafeInteger(x)&&x>=0;
const positiveOrNull=(x:unknown):x is number|null=>x===null||(nat(x)&&x>0);
function civil(s:string){
  if(!/^\d{4}-\d{2}-\d{2}$/.test(s)||s<'2015-01-01')return null;
  const n=Date.parse(s+'T00:00:00Z');
  return Number.isFinite(n)&&new Date(n).toISOString().slice(0,10)===s?n:null;
}
export function moscowDate(at=new Date()){
  return new Date(at.getTime()+3*3_600_000).toISOString().slice(0,10);
}
export function workTimeQuery(from:string,through:string,today:string){
  const a=civil(from),b=civil(through);
  if(a===null||b===null||b<a||through>today||b-a>=366*day)return null;
  const untilDate=new Date(b+day).toISOString().slice(0,10);
  if(civil(untilDate)===null)return null;
  return {fromDate:from,untilDate,periodMs:b-a+day,
    query:new URLSearchParams({fromDate:from,untilDate}).toString()};
}
export type WorkTimeQuery=NonNullable<ReturnType<typeof workTimeQuery>>;
export function readWorkTimeCapability(raw:unknown){
  return obj(raw)&&raw.version===1&&raw.enabled===true;
}
export function decodeWorkTime(raw:unknown,q:WorkTimeQuery):WorkTimeView|null{
  if(!obj(raw)||!obj(raw.presentation))return null;
  const v=raw.presentation;
  if(v.version!==1||v.fromDate!==q.fromDate||v.untilDate!==q.untilDate||
     v.timeZone!=='Europe/Moscow'||v.scope!=='current_assigned_roadside_orders'||
     v.historyCoverage!=='current_assignment_only'||v.coverage!=='partial'||
     v.use!=='personal_analytics_only'||!Array.isArray(v.phases)||v.phases.length!==4||
     !positiveOrNull(v.activeObservedMs)||!positiveOrNull(v.waitingObservedMs)||!positiveOrNull(v.allObservedMs)||
     !nat(v.conflictMs)||!nat(v.unclassifiedPeriodMs)||!nat(v.incompleteObservations)||!nat(v.excludedEstimates))return null;
  const phases:PhaseView[]=[];
  for(const phase of Object.keys(phaseLabels) as Phase[]){
    const rows=v.phases.filter(x=>obj(x)&&x.phase===phase);
    if(rows.length!==1)return null;
    const p=rows[0] as Record<string,unknown>;
    const state=p.state;
    if(state!=='observed_partial'&&state!=='no_usable_evidence'&&state!=='unavailable')return null;
    if(p.denominator!==(phase==='road'?'scoped_road_orders':'orders_with_voluntary_observations'))return null;
    const duration=p.durationMs,event=p.eventMs,reported=p.reportedMs;
    const expected=p.expectedOrders,usable=p.ordersWithUsableEvidence,missing=p.ordersWithoutUsableEvidence;
    if(state==='unavailable'){
      if(phase==='road'||[duration,event,reported,expected,usable,missing].some(x=>x!==null))return null;
    }else{
      if(!nat(expected)||!nat(usable)||!nat(missing)||usable+missing!==expected)return null;
      if(state==='observed_partial'){
        if(!nat(duration)||duration===0||duration>q.periodMs||!nat(event)||!nat(reported)||event+reported!==duration||usable===0)return null;
        if(phase==='road'?reported!==0:event!==0)return null;
      }else if(duration!==null||event!==null||reported!==null||usable!==0)return null;
    }
    phases.push({phase,state,durationMs:duration as number|null,eventMs:event as number|null,reportedMs:reported as number|null,
      expectedOrders:expected as number|null,ordersWithUsableEvidence:usable as number|null,ordersWithoutUsableEvidence:missing as number|null});
  }
  const active=phases.slice(0,3).reduce((sum,p)=>sum+(p.durationMs??0),0),waiting=phases[3].durationMs??0;
  if(v.activeObservedMs!==(active||null)||v.waitingObservedMs!==(waiting||null)||
     v.allObservedMs!==((active+waiting)||null)||active+waiting+v.conflictMs+v.unclassifiedPeriodMs!==q.periodMs)return null;
  let onsiteCoverage:WorkTimeView['onsiteCoverage']=null;
  const c=v.onsiteCoverage;
  if(c===null){
    if(phases.slice(1).some(p=>p.state!=='unavailable'))return null;
  }else{
    if(!obj(c)||!nat(c.arrivedOrders)||!nat(c.ordersWithOnsiteReports)||!nat(c.rejectedOnsiteReports)||
      c.ordersWithOnsiteReports>c.arrivedOrders||phases.slice(1).some(p=>p.state==='unavailable'))return null;
    onsiteCoverage={arrivedOrders:c.arrivedOrders,ordersWithOnsiteReports:c.ordersWithOnsiteReports,rejectedOnsiteReports:c.rejectedOnsiteReports};
  }
  return {phases,activeObservedMs:v.activeObservedMs,waitingObservedMs:v.waitingObservedMs,conflictMs:v.conflictMs,
    unclassifiedPeriodMs:v.unclassifiedPeriodMs,incompleteObservations:v.incompleteObservations,excludedEstimates:v.excludedEstimates,onsiteCoverage};
}
export function durationLabel(ms:number|null){
  if(ms===null)return 'Нет данных';
  if(ms>0&&ms<60_000)return 'Менее минуты';
  const m=Math.floor(ms/60_000);
  return m>=60?Math.floor(m/60)+' ч '+(m%60)+' мин':m+' мин';
}
