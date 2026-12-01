import {componentMoscowDay,projectComponentMaintenanceCalendar,type CalendarComponentItem} from './componentMaintenanceCalendar.ts';

export interface ComponentReminderIdentity{
  organizationId:string;vehicleId:string;componentId:string;installationEventId:string;policyRevisionId:string;recipientId:string;
}
export interface ComponentReminderPreferences{
  inboxEnabled:boolean;
  dateLeadDays:readonly number[];
  mileageUpcoming:boolean;
  mileageReached:boolean;
}
export interface CurrentComponentReminder{
  identity:ComponentReminderIdentity;
  asOfMs:number;
  recipientRole:'owner'|'mechanic';
  /** Explicit current responsibility and evidence authority, not inferred from global roles. */
  responsibilityVerified:true;
  preferences:ComponentReminderPreferences;
  item:CalendarComponentItem;
}
export type ReminderStage='km_upcoming'|'km_reached'|`date_${number}`;
const uuid=(v:unknown):v is string=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
export function componentReminderKey(c:ComponentReminderIdentity){
  const values=[c.organizationId,c.vehicleId,c.componentId,c.installationEventId,c.policyRevisionId,c.recipientId];
  if(!values.every(uuid))throw new Error('invalid_component_reminder_identity');
  return JSON.stringify(values);
}
export function parseComponentReminderCursor(value:string){
  let a:unknown;try{a=JSON.parse(value);}catch{throw new Error('invalid_component_reminder_cursor');}
  if(!Array.isArray(a)||a.length!==6||!a.every(uuid)||JSON.stringify(a)!==value)
    throw new Error('invalid_component_reminder_cursor');
  return {organizationId:a[0],vehicleId:a[1],componentId:a[2],installationEventId:a[3],policyRevisionId:a[4],recipientId:a[5]};
}
/** No implicit reminder settings. Calendar dates follow #342 Moscow civil
 * days; elapsed-time policy itself is unchanged. Mileage reaching/exceeding
 * a threshold is one stage, not a notification on every reading. */
export function componentReminderStages(current:CurrentComponentReminder,now:number):ReminderStage[]{
  const {identity,item,preferences:p}=current;
  componentReminderKey(identity);
  if(current.asOfMs!==now||current.responsibilityVerified!==true||
    !['owner','mechanic'].includes(current.recipientRole)||
    item.componentId!==identity.componentId||item.installationEventId!==identity.installationEventId||
    item.policyRevisionId!==identity.policyRevisionId)throw new Error('invalid_component_reminder_evidence');
  const today=componentMoscowDay(now);
  // Reuse the canonical calendar validation (not its bounded output).
  projectComponentMaintenanceCalendar({organizationId:identity.organizationId,from:today,to:today,asOfMs:now,
    plans:[{organizationId:identity.organizationId,vehicleId:identity.vehicleId,vehicleLabel:'vehicle',asOfMs:now,items:[item]}]});
  if(!p||typeof p.inboxEnabled!=='boolean'||typeof p.mileageUpcoming!=='boolean'||typeof p.mileageReached!=='boolean'||
    !Array.isArray(p.dateLeadDays)||p.dateLeadDays.length>12||
    p.dateLeadDays.some(n=>!Number.isInteger(n)||n<0||n>366)||new Set(p.dateLeadDays).size!==p.dateLeadDays.length)
    throw new Error('invalid_component_reminder_preferences');
  if(!p.inboxEnabled)return [];
  const stages:ReminderStage[]=[];
  if(item.dueAtMs!==null){
    const due=componentMoscowDay(item.dueAtMs);
    const remaining=(Date.parse(due+'T00:00:00Z')-Date.parse(today+'T00:00:00Z'))/86400000;
    if(p.dateLeadDays.includes(remaining))stages.push(`date_${remaining}`);
  }
  if(p.mileageUpcoming&&item.km.status==='upcoming')stages.push('km_upcoming');
  if(p.mileageReached&&(item.km.status==='due'||item.km.status==='overdue'))stages.push('km_reached');
  return stages;
}
