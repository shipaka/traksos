export type DefectDeadlineRequest={organizationId:string;audience:'owner'|'mechanic';from:string;to:string};
export const deadlinePriorities={critical:'Критическая',urgent:'Срочная',unclassified:'Не классифицирована',routine:'Плановая'} as const;
export const deadlineStatuses={open:'Открыта',deferred:'Отложена',in_repair:'В ремонте',awaiting_confirmation:'Ожидает проверки'} as const;
export type DeadlineRow={kind:'defect_deadline';vehicleId:string;vehicleLabel:string;defectId:string;
  description:string;priority:keyof typeof deadlinePriorities;status:keyof typeof deadlineStatuses;
  dueMs:number|null;day:string|null;overdue:boolean;assigned:boolean};
type Bucket={observedCount:number;items:DeadlineRow[];more:boolean};
const rec=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
const uuid=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(v);
const count=(v:unknown):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=0&&v<=20000;
const stamp=(v:unknown):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=0&&v<=8640000000000000;
const text=(v:unknown,n:number):v is string=>typeof v==='string'&&!!v.trim()&&v.length<=n;
const own=(o:object,v:unknown)=>typeof v==='string'&&Object.prototype.hasOwnProperty.call(o,v);
const dayValue=(s:string)=>/^\d{4}-\d{2}-\d{2}$/.test(s)&&s>='1970-01-01'&&s<='9999-12-30'?
  Date.parse(s+'T00:00:00Z'):NaN;
export function validDeadlineRequest(r:DefectDeadlineRequest){
  const a=dayValue(r.from),b=dayValue(r.to);
  return uuid(r.organizationId)&&['owner','mechanic'].includes(r.audience)&&Number.isFinite(a)&&Number.isFinite(b)&&
    new Date(a).toISOString().slice(0,10)===r.from&&new Date(b).toISOString().slice(0,10)===r.to&&b>=a&&b-a<62*86400000;
}
const fmt=new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Moscow',year:'numeric',month:'2-digit',day:'2-digit'});
function moscowDay(n:number){
  const p=fmt.formatToParts(n),get=(kind:string)=>p.find(x=>x.type===kind)?.value??'';
  return get('year').padStart(4,'0')+'-'+get('month')+'-'+get('day');
}
export function decodeDefectDeadlineCalendar(raw:unknown,req:DefectDeadlineRequest){
  if(!validDeadlineRequest(req)||!rec(raw)||raw.organizationId!==req.organizationId||raw.audience!==req.audience||
    raw.from!==req.from||raw.to!==req.to||raw.timezone!=='Europe/Moscow'||raw.source!=='canonical_defect_registry'||
    raw.bookingCreated!==false||raw.roadworthinessAssessed!==false||!stamp(raw.asOfMs))return null;
  const asOfMs=raw.asOfMs,base={...req,asOfMs};
  if(raw.coverage==='unavailable')return raw.summary===null?{...base,coverage:'unavailable' as const,summary:null}:null;
  if((raw.coverage!=='complete'&&raw.coverage!=='partial')||!rec(raw.summary))return null;
  const s=raw.summary;
  if(!count(s.observedOpen)||!count(s.observedOverdue)||!count(s.outsideRange)||s.observedOverdue>s.observedOpen)return null;
  const seen=new Set<string>(),labels=new Map<string,string>();
  function bucket(raw:unknown,kind:'range'|'backlog'|'undated'):Bucket|null{
    if(!rec(raw)||!count(raw.observedCount)||!Array.isArray(raw.items)||
      raw.items.length!==Math.min(100,raw.observedCount)||raw.more!==(raw.observedCount>100))return null;
    const items:DeadlineRow[]=[];
    let nonOverdueSeen=false;
    for(const d of raw.items){
      if(!rec(d)||d.kind!=='defect_deadline'||!uuid(d.vehicleId)||!uuid(d.defectId)||!text(d.vehicleLabel,200)||
        !text(d.description,2000)||!own(deadlinePriorities,d.priority)||!own(deadlineStatuses,d.status)||
        (d.dueMs!==null&&!stamp(d.dueMs))||typeof d.overdue!=='boolean'||typeof d.assigned!=='boolean')return null;
      const due=d.dueMs as number|null,day=due===null?null:moscowDay(due);
      if((day!==null&&!/^\d{4}-\d{2}-\d{2}$/.test(day))||d.day!==day||d.overdue!==(due!==null&&due<asOfMs)||
        (kind==='undated'?day!==null:day===null)||
        (kind==='range'&&(day!<req.from||day!>req.to))||
        (kind==='backlog'&&(day!>=req.from||!d.overdue)))return null;
      // The canonical projection sorts overdue rows before all non-overdue rows.
      if(d.overdue&&nonOverdueSeen)return null;
      if(!d.overdue)nonOverdueSeen=true;
      const key=d.vehicleId+':'+d.defectId;
      if(seen.has(key)||(labels.has(d.vehicleId)&&labels.get(d.vehicleId)!==d.vehicleLabel))return null;
      seen.add(key);labels.set(d.vehicleId,d.vehicleLabel);
      items.push({kind:'defect_deadline',vehicleId:d.vehicleId,defectId:d.defectId,vehicleLabel:d.vehicleLabel,
        description:d.description,priority:d.priority as DeadlineRow['priority'],status:d.status as DeadlineRow['status'],
        dueMs:due,day,overdue:d.overdue,assigned:d.assigned});
    }
    return {observedCount:raw.observedCount,items,more:raw.more as boolean};
  }
  const inRange=bucket(s.inRange,'range'),overdueBeforeRange=bucket(s.overdueBeforeRange,'backlog'),undated=bucket(s.undated,'undated');
  if(!inRange||!overdueBeforeRange||!undated||
    inRange.observedCount+overdueBeforeRange.observedCount+undated.observedCount+s.outsideRange!==s.observedOpen)return null;
  const visibleOverdue=inRange.items.filter(d=>d.overdue).length;
  const minOverdue=overdueBeforeRange.observedCount+visibleOverdue;
  // When a visible non-overdue row exists, all truncated rows must also be non-overdue.
  const hiddenPossibleOverdue=visibleOverdue===inRange.items.length?inRange.observedCount-inRange.items.length:0;
  // A past deadline before the range is in backlog; a deadline after the range
  // cannot already be overdue while the Moscow civil day is still within/before it.
  const today=moscowDay(asOfMs);
  const outsidePossibleOverdue=/^\d{4}-\d{2}-\d{2}$/.test(today)&&today<=req.to?0:s.outsideRange;
  if(s.observedOverdue<minOverdue||s.observedOverdue>minOverdue+hiddenPossibleOverdue+outsidePossibleOverdue)return null;
  return {...base,coverage:raw.coverage,summary:{observedOpen:s.observedOpen,observedOverdue:s.observedOverdue,
    outsideRange:s.outsideRange,inRange,overdueBeforeRange,undated}};
}
