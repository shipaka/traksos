import type {ComponentTaskScope} from '../../../server/src/domain/componentServiceTask.ts';
export type CalendarCapability={organizationId:string;membershipId:string;sessionKey:string;enabled:boolean;canOpenTask:boolean;reminderSettingsEnabled?:boolean;isCurrent:()=>boolean};
export type Preferences={inboxEnabled:boolean;dateLeadDays:number[];mileageUpcoming:boolean;mileageReached:boolean};
export type PreferenceSnapshot={organizationId:string;membershipId:string;revision:number;preferences:Preferences};
const uuid=(v:unknown):v is string=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const obj=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
export function calendarTaskScope(key:string,org:string):ComponentTaskScope|null{
  try{const a=JSON.parse(key);if(!Array.isArray(a)||a.length!==5||!a.every(uuid)||a[0]!==org||JSON.stringify(a)!==key)return null;
    return {organizationId:a[0],vehicleId:a[1],componentId:a[2],installationEventId:a[3],policyRevisionId:a[4]};
  }catch{return null;}
}
export function calendarTaskOpenPath(s:ComponentTaskScope){
  return '/api/fleet/organizations/'+s.organizationId+'/vehicles/'+s.vehicleId+'/components/'+s.componentId+
    '/installations/'+s.installationEventId+'/policies/'+s.policyRevisionId+'/task/open';
}
export function decodePreferences(raw:unknown,cap:Pick<CalendarCapability,'organizationId'|'membershipId'>):PreferenceSnapshot|null{
  if(!obj(raw)||!uuid(cap.organizationId)||!uuid(cap.membershipId)||raw.organizationId!==cap.organizationId||
    raw.membershipId!==cap.membershipId||typeof raw.revision!=='number'||!Number.isInteger(raw.revision)||raw.revision<0||
    raw.revision>2147483647||!obj(raw.preferences))return null;
  const p=raw.preferences;
  if(typeof p.inboxEnabled!=='boolean'||typeof p.mileageUpcoming!=='boolean'||typeof p.mileageReached!=='boolean'||
    !Array.isArray(p.dateLeadDays)||p.dateLeadDays.length>12||
    p.dateLeadDays.some(x=>!Number.isInteger(x)||x<0||x>366)||new Set(p.dateLeadDays).size!==p.dateLeadDays.length||
    (raw.revision===0&&(p.inboxEnabled||p.mileageUpcoming||p.mileageReached||p.dateLeadDays.length)))return null;
  return {organizationId:cap.organizationId,membershipId:cap.membershipId,revision:raw.revision,
    preferences:{inboxEnabled:p.inboxEnabled,dateLeadDays:[...p.dateLeadDays],mileageUpcoming:p.mileageUpcoming,mileageReached:p.mileageReached}};
}
export function taskOpenResult(raw:unknown,key:string){
  return obj(raw)&&raw.key===key&&typeof raw.replayed==='boolean'&&typeof raw.version==='number'&&Number.isInteger(raw.version)&&
    raw.version>=1&&raw.version<=1000&&(raw.replayed?['planned','assigned','accepted','completed','cancelled'].includes(String(raw.state)):
      raw.version===1&&raw.state==='planned');
}
