// Adapter contract for projectComponentServicePlan, not another calendar store.
export type ComponentAxisStatus='not_configured'|'unknown'|'scheduled'|'upcoming'|'due'|'overdue';
type Axis={status:ComponentAxisStatus;remaining:number|null};
export interface CalendarComponentItem{
  componentId:string;installationEventId:string;policyRevisionId:string|null;label:string;
  dueAtMs:number|null;time:Axis;km:Axis;status:ComponentAxisStatus;
}
export interface VehicleComponentPlan{
  organizationId:string;vehicleId:string;vehicleLabel:string;asOfMs:number;
  items:readonly CalendarComponentItem[];
}
export interface ComponentCalendarRow{
  key:string;vehicleId:string;vehicleLabel:string;componentId:string;label:string;day:string|null;
  status:ComponentAxisStatus;timeStatus:ComponentAxisStatus;kmStatus:ComponentAxisStatus;
  remainingKm:number|null;dueAtMs:number|null;
}
const DAY=86400000;
const uuid=(v:unknown):v is string=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const uint=(v:unknown):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=0;
const dateMs=(v:unknown):v is number=>uint(v)&&v<=8640000000000000;
const rank:Record<ComponentAxisStatus,number>={not_configured:0,scheduled:1,unknown:2,upcoming:3,due:4,overdue:5};
const status=(v:unknown):v is ComponentAxisStatus=>typeof v==='string'&&Object.prototype.hasOwnProperty.call(rank,v);
const day=(v:string)=>{
  const t=Date.parse(v+'T00:00:00Z');
  if(!/^\d{4}-\d{2}-\d{2}$/.test(v)||!Number.isFinite(t)||new Date(t).toISOString().slice(0,10)!==v||v<'1900-01-01'||v>'9999-12-30')
    throw new Error('invalid_component_calendar_range');
  return t;
};
const formatter=new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Moscow',year:'numeric',month:'2-digit',day:'2-digit'});
export function componentMoscowDay(ms:number){
  if(!dateMs(ms))throw new Error('invalid_component_calendar_date');
  const p=formatter.formatToParts(new Date(ms)),get=(k:string)=>p.find(x=>x.type===k)?.value??'';
  const d=get('year').padStart(4,'0')+'-'+get('month')+'-'+get('day');
  day(d);return d;
}
const attention=(s:ComponentAxisStatus)=>s==='upcoming'||s==='due'||s==='overdue'||s==='unknown';
function validAxis(a:Axis){
  if(!a||!status(a.status))return false;
  if(a.status==='unknown'||a.status==='not_configured')return a.remaining===null;
  if(typeof a.remaining!=='number'||!Number.isSafeInteger(a.remaining))return false;
  return a.status==='overdue'?a.remaining<0:a.status==='due'?a.remaining===0:a.remaining>0;
}
/** Date rows and attention rows are disjoint. A km-only item is never assigned
 * a date. An overdue date outside the chosen window remains in attention.
 * The authorized source supplies exactly one plan per vehicle at one asOf.
 */
export function projectComponentMaintenanceCalendar(input:{
  organizationId:string;from:string;to:string;asOfMs:number;plans:readonly VehicleComponentPlan[];
}){
  const {organizationId,from,to,asOfMs,plans}=input;
  if(!uuid(organizationId)||!dateMs(asOfMs)||day(to)<day(from)||day(to)-day(from)>=62*DAY||
    !Array.isArray(plans)||plans.length>5000)throw new Error('invalid_component_calendar_scope');
  const dated:ComponentCalendarRow[]=[],needsAttention:ComponentCalendarRow[]=[];
  const vehicles=new Set<string>(),components=new Set<string>();
  let total=0;
  for(const plan of plans){
    if(!plan||plan.organizationId!==organizationId||!uuid(plan.vehicleId)||plan.asOfMs!==asOfMs||
      vehicles.has(plan.vehicleId)||typeof plan.vehicleLabel!=='string'||!plan.vehicleLabel.trim()||plan.vehicleLabel.length>200||!Array.isArray(plan.items)||plan.items.length>10000)
      throw new Error('invalid_component_calendar_plan');
    vehicles.add(plan.vehicleId);
    for(const c of plan.items){
      if(++total>50000)throw new Error('component_calendar_limit');
      if(!c||!uuid(c.componentId)||components.has(c.componentId)||!uuid(c.installationEventId)||
        (c.policyRevisionId!==null&&!uuid(c.policyRevisionId))||
        typeof c.label!=='string'||!c.label.trim()||c.label.length>200||
        !status(c.status)||!validAxis(c.time)||!validAxis(c.km)||
        (c.dueAtMs!==null&&!dateMs(c.dueAtMs)))throw new Error('invalid_component_calendar_item');
      components.add(c.componentId);
      const expected=c.policyRevisionId===null?'unknown':rank[c.time.status]>=rank[c.km.status]?c.time.status:c.km.status;
      if(c.status!==expected||(c.policyRevisionId===null&&(c.dueAtMs!==null||c.time.status!=='not_configured'||c.km.status!=='not_configured'))||
        (c.dueAtMs===null&&c.time.remaining!==null)||(c.dueAtMs!==null&&c.time.remaining!==c.dueAtMs-asOfMs))
        throw new Error('inconsistent_component_calendar_item');
      const d=c.dueAtMs===null?null:componentMoscowDay(c.dueAtMs);
      const row:ComponentCalendarRow={key:JSON.stringify([organizationId,plan.vehicleId,c.componentId,c.installationEventId,c.policyRevisionId]),
        vehicleId:plan.vehicleId,vehicleLabel:plan.vehicleLabel,componentId:c.componentId,label:c.label,day:d,status:c.status,
        timeStatus:c.time.status,kmStatus:c.km.status,remainingKm:c.km.remaining,dueAtMs:c.dueAtMs};
      if(d!==null&&d>=from&&d<=to)dated.push(row);
      else if(attention(c.status)||attention(c.km.status)||attention(c.time.status))needsAttention.push(row);
    }
  }
  dated.sort((a,b)=>a.day!.localeCompare(b.day!)||rank[b.status]-rank[a.status]||a.key.localeCompare(b.key));
  needsAttention.sort((a,b)=>rank[b.status]-rank[a.status]||a.vehicleId.localeCompare(b.vehicleId)||a.key.localeCompare(b.key));
  return {organizationId,from,to,asOfMs,timezone:'Europe/Moscow' as const,
    dated:dated.slice(0,500),attention:needsAttention.slice(0,500),
    truncated:dated.length>500||needsAttention.length>500,
    advisoryOnly:true as const};
}
