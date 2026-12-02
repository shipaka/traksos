// Calendar view of the existing canonical defect registry. Deadlines are
// obligations, not bookings, mechanic availability or work appointments.
const DAY=86400000;
const MAX_DATE=8640000000000000;
const uuid=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(v);
const text=(v:unknown,max:number):v is string=>typeof v==='string'&&!!v.trim()&&v.length<=max;
const ms=(v:unknown):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=0&&v<=MAX_DATE;
const priorities=['critical','urgent','unclassified','routine'] as const;
const statuses=['open','deferred','in_repair','awaiting_confirmation','resolved'] as const;
type Priority=typeof priorities[number];
type Status=typeof statuses[number];
type Section<T>={complete:boolean;items:readonly T[]}|null;
type Vehicle={vehicleId:string;label:string};
type CanonicalDefect={
  ownerId:string;vehicleId:string;defectId:string;description:string;
  priority:Priority;status:Status;dueMs:number|null;responsibleId:string|null;
  reportedAtMs:number;lastEventAtMs:number;overdue:boolean;roadworthiness:'not_assessed';
};
export type DefectDeadlineInput={
  organizationId:string;audience:'owner'|'mechanic';asOfMs:number;
  vehicles:Section<Vehicle>;defects:Section<CanonicalDefect>;
};
type CalendarRow={kind:'defect_deadline';vehicleId:string;vehicleLabel:string;defectId:string;
  description:string;priority:Priority;status:Exclude<Status,'resolved'>;
  dueMs:number|null;day:string|null;overdue:boolean;assigned:boolean};
const fail=():never=>{throw Error('invalid_defect_deadline_snapshot');};
const invalidRange=():never=>{throw Error('invalid_defect_deadline_range');};
function dayValue(v:string){
  if(typeof v!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(v)||v<'1970-01-01'||v>'9999-12-30')return invalidRange();
  const n=Date.parse(v+'T00:00:00Z');
  if(!Number.isFinite(n)||new Date(n).toISOString().slice(0,10)!==v)return invalidRange();
  return n;
}
const fmt=new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Moscow',year:'numeric',month:'2-digit',day:'2-digit'});
function moscowDay(n:number){
  const p=fmt.formatToParts(n),get=(kind:string)=>p.find(x=>x.type===kind)?.value??'';
  const date=get('year').padStart(4,'0')+'-'+get('month')+'-'+get('day');
  if(!/^\d{4}-\d{2}-\d{2}$/.test(date))return fail();
  return date;
}
const cmp=(a:CalendarRow,b:CalendarRow)=>Number(b.overdue)-Number(a.overdue)||
  (a.dueMs??Number.MAX_SAFE_INTEGER)-(b.dueMs??Number.MAX_SAFE_INTEGER)||
  priorities.indexOf(a.priority)-priorities.indexOf(b.priority)||
  a.vehicleId.localeCompare(b.vehicleId)||a.defectId.localeCompare(b.defectId);
const LIMIT=100;
function bucket(items:CalendarRow[]){
  return {observedCount:items.length,items:items.sort(cmp).slice(0,LIMIT),more:items.length>LIMIT};
}
// Caller must obtain complete/partial canonical defect coverage and the
// authorized current vehicle cohort in the SAME snapshot (see #342
// FleetTechnicalWorkspaceSource). Do not use the already-truncated queue.
// This function does not authorize users or infer coverage from an empty list.
export function buildFleetDefectDeadlineCalendar(s:DefectDeadlineInput,from:string,to:string){
  const first=dayValue(from),last=dayValue(to);
  if(last<first||last-first>=62*DAY)invalidRange();
  if(!uuid(s.organizationId)||!['owner','mechanic'].includes(s.audience)||!ms(s.asOfMs))fail();
  const base={organizationId:s.organizationId,audience:s.audience,asOfMs:s.asOfMs,
    timezone:'Europe/Moscow' as const,from,to,source:'canonical_defect_registry' as const,
    bookingCreated:false as const,roadworthinessAssessed:false as const};
  const vehicles=s.vehicles,defects=s.defects;
  if(vehicles!==null&&(typeof vehicles.complete!=='boolean'||vehicles.items.length>5000))fail();
  if(defects!==null&&(typeof defects.complete!=='boolean'||defects.items.length>20000||vehicles===null))fail();
  const labels=new Map<string,string>();
  for(const v of vehicles?.items??[]){
    if(!uuid(v.vehicleId)||!text(v.label,200)||labels.has(v.vehicleId))fail();
    labels.set(v.vehicleId,v.label);
  }
  if(defects===null)return {...base,coverage:'unavailable' as const,summary:null};
  const seen=new Set<string>(),inRange:CalendarRow[]=[],overdueBeforeRange:CalendarRow[]=[],undated:CalendarRow[]=[];
  let observedOpen=0,observedOverdue=0,outsideRange=0;
  for(const d of defects.items){
    const key=JSON.stringify([d.vehicleId,d.defectId]);
    if(d.ownerId!==s.organizationId||!labels.has(d.vehicleId)||!uuid(d.defectId)||seen.has(key)||
      !text(d.description,2000)||!priorities.includes(d.priority)||!statuses.includes(d.status)||
      !ms(d.reportedAtMs)||!ms(d.lastEventAtMs)||d.lastEventAtMs<d.reportedAtMs||d.lastEventAtMs>s.asOfMs||
      (d.dueMs!==null&&!ms(d.dueMs))||(d.responsibleId!==null&&!uuid(d.responsibleId))||
      d.roadworthiness!=='not_assessed'||d.overdue!==(d.status!=='resolved'&&d.dueMs!==null&&s.asOfMs>d.dueMs))fail();
    seen.add(key);
    if(d.status==='resolved')continue;
    observedOpen++;if(d.overdue)observedOverdue++;
    const day=d.dueMs===null?null:moscowDay(d.dueMs);
    const row:CalendarRow={kind:'defect_deadline',vehicleId:d.vehicleId,vehicleLabel:labels.get(d.vehicleId)!,
      defectId:d.defectId,description:d.description,priority:d.priority,status:d.status,
      dueMs:d.dueMs,day,overdue:d.overdue,assigned:d.responsibleId!==null};
    if(day===null)undated.push(row);
    else if(day>=from&&day<=to)inRange.push(row);
    else if(day<from&&d.overdue)overdueBeforeRange.push(row);
    else outsideRange++;
  }
  return {...base,coverage:vehicles!.complete&&defects.complete?'complete' as const:'partial' as const,
    summary:{observedOpen,observedOverdue,outsideRange,inRange:bucket(inRange),
      overdueBeforeRange:bucket(overdueBeforeRange),undated:bucket(undated)}};
}
