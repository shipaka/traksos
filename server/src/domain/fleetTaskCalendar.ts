import {z} from 'zod';
import {bad} from '../http/router.ts';
import {classifyFleetDueDate} from './fleetDueDate.ts';
import type {TaskRevision} from './fleetTechnicalTask.ts';

export const taskFilter=z.enum(['all','active','overdue','due_today','scheduled','no_date','awaiting_decision','reported','closed']);
export type TaskFilter=z.output<typeof taskFilter>;
export type TaskCalendar={today:string;timeZone:string};
export type TaskDeadline='awaiting_decision'|'reported'|'closed'|'overdue'|'due_today'|'scheduled'|'no_date';
export function validateTaskDay(value:unknown){
  const result=classifyFleetDueDate({dueDate:value,today:value,source:'owner_confirmed',leadDays:0});
  if(result.status!=='due_today')throw bad('invalid_calendar_day','Проверьте календарную дату');
  return value as string;
}
export function taskCalendarAt(now:Date,timeZone:string):TaskCalendar{
  // Organization timezone MUST be supplied by an authorized server-side source.
  if(typeof timeZone!=='string'||!timeZone.trim()||timeZone.length>100||!Number.isFinite(now.getTime()))
    throw bad('calendar_unavailable','Календарь организации не настроен');
  try{
    const fmt=new Intl.DateTimeFormat('en-CA',{timeZone,year:'numeric',month:'2-digit',day:'2-digit'});
    const parts=fmt.formatToParts(now);
    const get=(type:string)=>parts.find(p=>p.type===type)?.value;
    return {today:validateTaskDay(get('year')+'-'+get('month')+'-'+get('day')),timeZone:fmt.resolvedOptions().timeZone};
  }catch{throw bad('calendar_unavailable','Календарь организации не настроен')}
}
export function taskDeadline(item:Pick<TaskRevision,'status'|'dueOn'>,today:string):TaskDeadline{
  validateTaskDay(today);
  if(item.status==='proposed')return 'awaiting_decision';
  if(item.status==='reported')return 'reported';
  if(item.status==='closed'||item.status==='rejected')return 'closed';
  if(item.dueOn===null)return 'no_date';
  validateTaskDay(item.dueOn);
  return item.dueOn<today?'overdue':item.dueOn===today?'due_today':'scheduled';
}
// Do not expose employee IDs, assignment IDs, decision notes or old revisions.
export function projectMechanicTask(item:TaskRevision,today:string){
  return {taskId:item.taskId,revision:item.revision,work:item.work,status:item.status,
    dueOn:item.dueOn,changedAt:item.changedAt,deadline:taskDeadline(item,today)};
}
