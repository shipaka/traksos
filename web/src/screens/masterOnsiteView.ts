export const onsiteLabels={diagnosis:'Диагностика',repair:'Ремонт',waiting_parts:'Ожидание запчастей'} as const;
export type OnsitePhase=keyof typeof onsiteLabels;
export type Command={requestId:string;assignmentEventId:string;phase:OnsitePhase;startMs:number;endMs:number};
export type Report=Command&{id:string};
export type Snapshot={assignmentEventId:string;arrivalMs:number;canAppend:boolean;reports:Report[]};
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const bigintId=(x:unknown):x is string=>typeof x==='string'&&/^[1-9][0-9]{0,18}$/.test(x);
const ms=(x:unknown):x is number=>typeof x==='number'&&Number.isSafeInteger(x)&&x>=Date.UTC(2015,0,1)&&x<=Date.UTC(9999,11,31);
const obj=(x:unknown):x is Record<string,unknown>=>!!x&&typeof x==='object'&&!Array.isArray(x);
const phase=(x:unknown):x is OnsitePhase=>typeof x==='string'&&Object.hasOwn(onsiteLabels,x);
const day=86_400_000,offset=3*3_600_000;
function decodeReport(raw:unknown):Report|null{
  if(!obj(raw)||!bigintId(raw.id)||typeof raw.requestId!=='string'||!uuid.test(raw.requestId)||
    !bigintId(raw.assignmentEventId)||!phase(raw.phase)||!ms(raw.startMs)||!ms(raw.endMs)||
    raw.endMs<=raw.startMs||raw.endMs-raw.startMs>day)return null;
  return {id:raw.id,requestId:raw.requestId,assignmentEventId:raw.assignmentEventId,
    phase:raw.phase,startMs:raw.startMs,endMs:raw.endMs};
}
export function decodeOnsiteSnapshot(raw:unknown):Snapshot|null{
  if(!obj(raw)||raw.evidence!=='master_report'||!bigintId(raw.assignmentEventId)||
    !ms(raw.arrivalMs)||typeof raw.canAppend!=='boolean'||!Array.isArray(raw.reports)||raw.reports.length>200)return null;
  const reports:Report[]=[];const ids=new Set<string>(),keys=new Set<string>();
  for(const item of raw.reports){
    const row=decodeReport(item);
    if(!row||row.assignmentEventId!==raw.assignmentEventId||row.startMs<raw.arrivalMs||
      ids.has(row.id)||keys.has(row.requestId))return null;
    ids.add(row.id);keys.add(row.requestId);reports.push(row);
  }
  reports.sort((a,b)=>a.startMs-b.startMs);
  if(reports.some((r,i)=>i>0&&reports[i-1].endMs>r.startMs))return null;
  return {assignmentEventId:raw.assignmentEventId,arrivalMs:raw.arrivalMs,canAppend:raw.canAppend,reports};
}
export const sameCommand=(a:Command,b:Command)=>a.requestId===b.requestId&&
  a.assignmentEventId===b.assignmentEventId&&a.phase===b.phase&&a.startMs===b.startMs&&a.endMs===b.endMs;
export function decodeOnsiteReceipt(raw:unknown,command:Command):Report|null{
  if(!obj(raw)||raw.evidence!=='master_report'||typeof raw.replayed!=='boolean')return null;
  const report=decodeReport(raw.report);
  return report&&sameCommand(report,command)?report:null;
}
// datetime-local inputs are explicitly Moscow civil time, not device timezone.
export function parseMoscowLocal(s:string):number|null{
  if(!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(s))return null;
  const n=Date.parse(s+':00Z');
  return Number.isFinite(n)&&new Date(n).toISOString().slice(0,16)===s&&ms(n-offset)?n-offset:null;
}
export function moscowLocal(msValue:number){return new Date(msValue+offset).toISOString().slice(0,16);}
export function buildOnsiteCommand(snapshot:Snapshot,requestId:string,p:unknown,start:string,end:string,now:number):Command|null{
  const startMs=parseMoscowLocal(start),endMs=parseMoscowLocal(end);
  if(!snapshot.canAppend||snapshot.reports.length>=200||!uuid.test(requestId)||!phase(p)||
    startMs===null||endMs===null||startMs<snapshot.arrivalMs||endMs<=startMs||endMs>now||
    endMs-startMs>day||snapshot.reports.some(r=>r.startMs<endMs&&startMs<r.endMs))return null;
  return {requestId,assignmentEventId:snapshot.assignmentEventId,phase:p,startMs,endMs};
}
