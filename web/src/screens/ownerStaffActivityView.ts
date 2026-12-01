type Stats={sampleCount:number;meanMs:number|null;medianMs:number|null;p90Ms:number|null};
type Coverage={coverage:'observed'|'partial';scanned:number;invalid:number;unattributed:number;truncated:boolean};
type Employee={actorId:string;support:{firstReplies:Stats;deadlineKnown:number;replyLate:number};
  moderation:{decisionCycles:Stats;dispute:number;appeal:number;review:number;reopenedObserved:number}};
export type ActivityReport={window:{startMs:number;endMs:number};sources:{support:Coverage;moderation:Coverage&{observedReopens:number}};employees:Employee[]};
const object=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
const count=(n:unknown):n is number=>typeof n==='number'&&Number.isSafeInteger(n)&&n>=0&&n<=10000;
const duration=(n:unknown):n is number=>typeof n==='number'&&Number.isSafeInteger(n)&&n>=0&&n<=8640000000000000;
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function stats(v:unknown):Stats{
  if(!object(v)||!count(v.sampleCount))throw Error('Invalid activity statistics');
  const metrics=[v.meanMs,v.medianMs,v.p90Ms];
  if(v.sampleCount===0?metrics.some(x=>x!==null):metrics.some(x=>!duration(x)))throw Error('Invalid duration sample');
  return {sampleCount:v.sampleCount,meanMs:v.meanMs as number|null,medianMs:v.medianMs as number|null,p90Ms:v.p90Ms as number|null};
}
function source(v:unknown):Coverage{
  if(!object(v)||(v.coverage!=='observed'&&v.coverage!=='partial')||!count(v.scanned)||!count(v.invalid)||!count(v.unattributed)||
    v.invalid+v.unattributed>v.scanned||typeof v.truncated!=='boolean'||
    (v.coverage==='observed'&&(v.invalid>0||v.unattributed>0||v.truncated)))throw Error('Invalid activity coverage');
  return {coverage:v.coverage,scanned:v.scanned,invalid:v.invalid,unattributed:v.unattributed,truncated:v.truncated};
}
export function decodeStaffActivity(v:unknown,startDay:string,endDayExclusive:string):ActivityReport{
  if(!object(v)||v.coverage!=='retained_events_only'||v.historicalRetentionConfirmed!==false||v.qualityScore!==null||
    v.individualSlaForDisputes!==null||v.supportRepeatRequests!==null||v.activeWorkingTime!==null||!object(v.window)||
    v.window.startMs!==Date.parse(startDay+'T00:00:00Z')||v.window.endMs!==Date.parse(endDayExclusive+'T00:00:00Z')||
    !duration(v.window.startMs)||!duration(v.window.endMs)||v.followupCutoffMs!==v.window.endMs||
    !object(v.sources)||!Array.isArray(v.employees)||v.employees.length>20000)throw Error('Invalid activity report');
  const support=source(v.sources.support),moderation=source(v.sources.moderation);
  if(!object(v.sources.moderation)||!count(v.sources.moderation.observedReopens)||v.sources.moderation.observedReopens>moderation.scanned)
    throw Error('Invalid reopen count');
  const observedReopens=v.sources.moderation.observedReopens,seen=new Set<string>();
  const employees:Employee[]=v.employees.map((r:unknown)=>{
    if(!object(r)||typeof r.actorId!=='string'||!uuid.test(r.actorId)||seen.has(r.actorId)||!object(r.support)||!object(r.moderation))
      throw Error('Invalid employee evidence');
    seen.add(r.actorId);
    const s=r.support,m=r.moderation,firstReplies=stats(s.firstReplies),decisionCycles=stats(m.decisionCycles);
    if(!count(s.deadlineKnown)||!count(s.replyLate)||s.deadlineKnown>firstReplies.sampleCount||s.replyLate>s.deadlineKnown||
      !count(m.dispute)||!count(m.appeal)||!count(m.review)||!count(m.reopenedObserved)||
      m.dispute+m.appeal+m.review!==decisionCycles.sampleCount||m.reopenedObserved>decisionCycles.sampleCount)
      throw Error('Invalid activity counts');
    return {actorId:r.actorId,support:{firstReplies,deadlineKnown:s.deadlineKnown,replyLate:s.replyLate},
      moderation:{decisionCycles,dispute:m.dispute,appeal:m.appeal,review:m.review,reopenedObserved:m.reopenedObserved}};
  });
  if(employees.reduce((n,r)=>n+r.support.firstReplies.sampleCount,0)!==support.scanned-support.invalid-support.unattributed||
    employees.reduce((n,r)=>n+r.moderation.decisionCycles.sampleCount,0)!==moderation.scanned-moderation.invalid-moderation.unattributed)
    throw Error('Inconsistent activity counts');
  return {window:{startMs:v.window.startMs,endMs:v.window.endMs},sources:{support,moderation:{...moderation,observedReopens}},employees};
}
export function elapsed(ms:number|null){
  if(ms===null)return '—';
  const min=Math.floor(ms/60000),days=Math.floor(min/1440),hours=Math.floor((min%1440)/60);
  return (days?days+' д ': '')+(hours?hours+' ч ':'')+(min%60)+' мин';
}
