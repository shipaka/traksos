import type {LeaseCalendarRow} from './fleetLeaseCalendarView.ts';

export type LeaseWorkspaceFilter={kind:'all'|LeaseCalendarRow['kind'];status:'all'|LeaseCalendarRow['status']};
export type LeaseWorkspacePreset='today'|'past'|'next'|'around';
const minimum='1900-01-01',maximum='9999-12-30';
function civil(value:string){
  if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(value)||value<minimum||value>maximum)return null;
  const ms=Date.parse(value+'T00:00:00Z');
  return Number.isFinite(ms)&&new Date(ms).toISOString().slice(0,10)===value?ms:null;
}
/** Calendar periods are anchored to the server's Moscow civil date, not
 * browser timezone. Inclusive range never exceeds 61 days here. */
export function leaseWorkspaceRangePreset(today:string,preset:LeaseWorkspacePreset){
  const n=civil(today);
  if(n===null)return {from:'',to:''};
  const bounds={today:[0,0],past:[-30,0],next:[0,30],around:[-30,30]} as const;
  const v=bounds[preset];if(!v)return {from:'',to:''};
  const shift=(days:number)=>new Date(Math.max(Date.parse(minimum),Math.min(Date.parse(maximum),n+days*86400000))).toISOString().slice(0,10);
  return {from:shift(v[0]),to:shift(v[1])};
}
export function filterLeaseWorkspaceRows(rows:readonly LeaseCalendarRow[],filter:LeaseWorkspaceFilter){
  return rows.filter(x=>(filter.kind==='all'||x.kind===filter.kind)&&(filter.status==='all'||x.status===filter.status));
}
export function leaseWorkspaceCounts(rows:readonly LeaseCalendarRow[]){
  const counts={overdue:0,due_today:0,upcoming:0};
  for(const row of rows)counts[row.status]++;
  return counts;
}
