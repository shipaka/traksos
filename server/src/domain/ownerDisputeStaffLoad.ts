// #338: advisory capacity model, never a permission check or assignment.
export type StaffShift={startAt:number;endAt:number;capacity:number};
export type StaffSchedule={staffId:string;shifts:StaffShift[]};
export type StaffRoster={version:string;staff:StaffSchedule[]};
export type StaffLoadEvidence={staffId:string;eligible:boolean;openDisputes:number|null};
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const time=(x:number)=>Number.isSafeInteger(x)&&x>=0&&x<=8640000000000000;
const MAX_SHIFT=24*60*60*1000;
export function validateStaffRoster(roster:StaffRoster){
  if(!roster||typeof roster.version!=='string'||!/^[a-zA-Z0-9_-]{1,60}$/.test(roster.version)||
    !Array.isArray(roster.staff)||roster.staff.length>100)throw Error('Invalid staff roster');
  const ids=new Set<string>();
  for(const s of roster.staff){
    if(!s||!uuid.test(s.staffId)||ids.has(s.staffId)||!Array.isArray(s.shifts)||s.shifts.length>100)
      throw Error('Invalid staff schedule');
    ids.add(s.staffId);
    let lastEnd=-1;
    for(const shift of s.shifts){
      if(!shift||!time(shift.startAt)||!time(shift.endAt)||shift.endAt<=shift.startAt||
        shift.endAt-shift.startAt>MAX_SHIFT||shift.startAt<lastEnd||
        !Number.isInteger(shift.capacity)||shift.capacity<1||shift.capacity>1000)
        throw Error('Invalid or overlapping shift');
      lastEnd=shift.endAt;
    }
  }
  return roster;
}
export function projectStaffLoad(roster:StaffRoster,evidence:readonly StaffLoadEvidence[],asOf:number){
  validateStaffRoster(roster);
  if(!time(asOf)||!Array.isArray(evidence)||evidence.length>100)throw Error('Invalid staff observation');
  const known=new Set(roster.staff.map(s=>s.staffId)),map=new Map<string,StaffLoadEvidence>();
  for(const e of evidence){
    if(!e||!known.has(e.staffId)||map.has(e.staffId)||typeof e.eligible!=='boolean'||
      (e.openDisputes!==null&&(!Number.isSafeInteger(e.openDisputes)||e.openDisputes<0)))throw Error('Invalid load evidence');
    map.set(e.staffId,e);
  }
  const items=roster.staff.map(s=>{
    const e=map.get(s.staffId),shift=s.shifts.find(x=>x.startAt<=asOf&&asOf<x.endAt);
    const status=!e?'unknown':!e.eligible?'ineligible':!shift?'off_shift':e.openDisputes===null?'unknown':
      e.openDisputes>=shift.capacity?'at_capacity':'candidate';
    return {staffId:s.staffId,status,openDisputes:e?.eligible?e.openDisputes:null,
      capacity:e?.eligible&&shift?shift.capacity:null,shiftEndAt:e?.eligible&&shift?shift.endAt:null};
  });
  // Fraction comparison avoids rounded percentage ties. All candidates have
  // load < capacity <= 1000. Lower load then stable ID break ties.
  const candidates=items.filter(x=>x.status==='candidate').sort((a,b)=>
    a.openDisputes!*b.capacity!-b.openDisputes!*a.capacity!||
    a.openDisputes!-b.openDisputes!||(a.staffId<b.staffId?-1:1));
  return {asOf,rosterVersion:roster.version,coverage:items.some(x=>x.status==='unknown')?'partial' as const:'configured_roster_only' as const,
    items,recommendedStaffId:candidates[0]?.staffId??null,
    routing:candidates.length?'recommendation_only' as const:'admin_queue' as const};
}
