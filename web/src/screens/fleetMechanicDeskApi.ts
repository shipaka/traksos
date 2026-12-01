import { get } from '../api.ts';
import { outcomeLabels,statusLabels,type Outcome } from './fleetDefectSheetModel.ts';

export type Vehicle={id:string;brand:string;model:string|null;year:number|null};
export type VehiclePage={vehicles:Vehicle[];nextCursor:string|null};
export type RecentSheet={sheetId:string;revision:number;status:'draft'|'confirmed';
  observedAt:string;changedAt:string;outcome:Outcome;defectCount:number};
export type TaskStatus='proposed'|'approved'|'in_progress'|'reported'|'closed'|'rejected';
export type TaskDeadline='awaiting_decision'|'reported'|'closed'|'overdue'|'due_today'|'scheduled'|'no_date';
export type TaskFilter='all'|'active'|TaskDeadline;
export type TaskItem={taskId:string;revision:number;work:string;status:TaskStatus;dueOn:string|null;
  changedAt:string;deadline:TaskDeadline};
export type TaskPage={items:TaskItem[];today:string;timeZone:string;nextAfter:string|null};
export type TaskOverview={state:'not_enabled'|'unavailable'|'calendar_unavailable'}|({state:'available'}&TaskPage);
export type MaintenanceItem={kind:'maintenance'|'inspection';state:'unavailable'}|
  {kind:'maintenance'|'inspection';state:'available';dueOn:string|null;
    status:'unknown'|'upcoming'|'due_today'|'overdue'|'scheduled';daysRemaining:number|null};
export type MaintenancePage={today:string;timeZone:string;items:MaintenanceItem[]};
export type RepairItem={key:string;source:'roadside'|'workshop';status:string;
  phase:'active'|'pending'|'closed'|'not_completed'|'unknown';createdAt:string;plannedOn:string|null;closedAt:string|null};
export type RepairPage={items:RepairItem[];truncated:boolean;scope:'explicitly_authorized_sources'};
export type Overview={defects:{state:'unavailable'}|{state:'available';items:RecentSheet[];hasMore:boolean};
  repairs:{state:'not_enabled'|'separate_read'};maintenance:{state:'not_enabled'|'separate_read'};tasks:TaskOverview};
export type Summary={id:string;revision:number;status:'draft'|'confirmed';observed_at:string};
export type SheetPage={items:Summary[];nextAfter:string|null};
export type Revision={sheetId:string;revision:number;previousRevision:number|null;
  status:'draft'|'confirmed';changedAt:string;observedAt:string;odometerKm?:number;outcome:Outcome;
  confirmedAt:string|null;defects:{id:string;component:string;description:string;
    recommendedWork?:string;photoCount:number}[]};
export type HistoryPage={latestRevision:number;items:Revision[];nextBefore:number|null};

export {outcomeLabels,statusLabels};
const root=(org:string)=>'/api/fleet/organizations/'+encodeURIComponent(org)+'/mechanic/vehicles';
const vehicle=(org:string,id:string)=>root(org)+'/'+encodeURIComponent(id);
const cursor=(after:string|null)=>after?'?after='+encodeURIComponent(after):'';
export const mechanicDeskApi={
  vehicles:(org:string,after:string|null)=>get<VehiclePage>(root(org)+cursor(after)),
  overview:(org:string,id:string)=>get<Overview>(vehicle(org,id)+'/overview'),
  maintenance:(org:string,id:string)=>get<MaintenancePage>(vehicle(org,id)+'/maintenance'),
  repairs:(org:string,id:string,filter:'all'|'active')=>get<RepairPage>(vehicle(org,id)+'/repairs?filter='+filter),
  tasks:(org:string,id:string,filter:TaskFilter,after:string|null,day:string)=>
    get<TaskPage>(vehicle(org,id)+'/tasks?'+new URLSearchParams({filter,...(after?{after}:{}),...(day?{day}:{})}).toString()),
  sheets:(org:string,id:string,after:string|null)=>get<SheetPage>(vehicle(org,id)+'/defect-sheets'+cursor(after)),
  history:(org:string,id:string,sheet:string,before:number|null)=>
    get<HistoryPage>(vehicle(org,id)+'/defect-sheets/'+encodeURIComponent(sheet)+(before?'?before='+before:'')),
};
