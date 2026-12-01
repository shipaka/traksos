import { get } from '../api.ts';
import { outcomeLabels,statusLabels,type Outcome } from './fleetDefectSheetModel.ts';

export type Vehicle={id:string;brand:string;model:string|null;year:number|null};
export type VehiclePage={vehicles:Vehicle[];nextCursor:string|null};
export type RecentSheet={sheetId:string;revision:number;status:'draft'|'confirmed';
  observedAt:string;changedAt:string;outcome:Outcome;defectCount:number};
export type Overview={defects:{state:'unavailable'}|{state:'available';items:RecentSheet[];hasMore:boolean};
  repairs:{state:'not_enabled'};maintenance:{state:'not_enabled'};tasks:{state:'not_enabled'}};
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
  sheets:(org:string,id:string,after:string|null)=>get<SheetPage>(vehicle(org,id)+'/defect-sheets'+cursor(after)),
  history:(org:string,id:string,sheet:string,before:number|null)=>
    get<HistoryPage>(vehicle(org,id)+'/defect-sheets/'+encodeURIComponent(sheet)+(before?'?before='+before:'')),
};
