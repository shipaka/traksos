import {get,post} from '../api.ts';
import type {Report,ReportPage,ReportFilter,ReportHistory,Pending} from './fleetDriverReportModel.ts';
const root=(org:string,vehicle:string)=>'/api/fleet/organizations/'+encodeURIComponent(org)+
  '/vehicles/'+encodeURIComponent(vehicle)+'/driver-reports';
export const reportApi={
  list:(org:string,vehicle:string,status:ReportFilter,after:string|null)=>
    get<ReportPage>(root(org,vehicle)+'?'+new URLSearchParams({status,...(after?{after}:{})})),
  write:(org:string,vehicle:string,pending:Pending)=>
    post<{item:Report;replayed:boolean}>(root(org,vehicle),JSON.parse(pending.body)),
  history:(org:string,vehicle:string,id:string,before:number|null)=>
    get<ReportHistory>(root(org,vehicle)+'/'+encodeURIComponent(id)+'/history'+(before?'?before='+before:'')),
};
