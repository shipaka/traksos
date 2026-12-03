import {validDeadlineRequest,type DefectDeadlineRequest} from './fleetDefectDeadlineView.ts';
export type DeadlinePeriod={from:string;to:string};
export type DeadlinePreset=7|14|30;
const fmt=new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Moscow',year:'numeric',month:'2-digit',day:'2-digit'});
const DAY=86400000;
export function deadlineMoscowDay(now:number){
  if(!Number.isSafeInteger(now)||now<0||now>8640000000000000)throw Error('invalid_deadline_clock');
  const p=fmt.formatToParts(now),get=(kind:string)=>p.find(x=>x.type===kind)?.value??'';
  const date=get('year').padStart(4,'0')+'-'+get('month')+'-'+get('day');
  if(!/^\d{4}-\d{2}-\d{2}$/.test(date)||date<'1970-01-01'||date>'9999-12-30')throw Error('invalid_deadline_clock');
  return date;
}
export function deadlinePreset(now:number,days:DeadlinePreset):DeadlinePeriod{
  if(![7,14,30].includes(days))throw Error('invalid_deadline_preset');
  const from=deadlineMoscowDay(now);
  const to=new Date(Date.parse(from+'T00:00:00Z')+(days-1)*DAY).toISOString().slice(0,10);
  if(!/^\d{4}-\d{2}-\d{2}$/.test(to)||to>'9999-12-30')throw Error('invalid_deadline_range');
  return {from,to};
}
export function applyDeadlinePeriod(scope:Pick<DefectDeadlineRequest,'organizationId'|'audience'>,period:DeadlinePeriod){
  const request:DefectDeadlineRequest={organizationId:scope.organizationId,audience:scope.audience,from:period.from,to:period.to};
  return validDeadlineRequest(request)?request:null;
}
