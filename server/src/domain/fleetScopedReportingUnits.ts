import type {ReportingUnitProjection} from './fleetReportingUnits.ts';
export type ScopedVehicle={vehicleId:string;label:string};
export type ScopedUnit={unitId:string;label:string;kind:'branch'|'base'|'group';parentId:string|null;vehicleCount:number};
// Only the intersection of live canonical vehicle permissions and a
// verified assignment epoch may be displayed. No hierarchy/label of an
// unrelated unit, no historic vehicle list, no implicit access to siblings.
export function scopedReportingUnits(organizationId:string,registry:ReportingUnitProjection,
  cohort:readonly ScopedVehicle[],verifiedAssignmentVehicleIds:readonly string[],complete:boolean){
  if(registry.organizationId!==organizationId||registry.accessGranted!==false||registry.employmentChanged!==false||
    cohort.length>5000||registry.units.length>2000||typeof complete!=='boolean')throw Error('invalid_scoped_unit_snapshot');
  const vehicles=new Map(cohort.map(v=>[v.vehicleId,v])),verified=new Set(verifiedAssignmentVehicleIds);
  if(vehicles.size!==cohort.length||verified.size!==verifiedAssignmentVehicleIds.length||
    [...verified].some(id=>!vehicles.has(id))||cohort.some(v=>!v.vehicleId||!v.label||v.label.length>200))throw Error('invalid_scoped_unit_snapshot');
  const unitMap=new Map(registry.units.map(u=>[u.unitId,u])),assignments=new Map(registry.vehicles.map(v=>[v.vehicleId,v]));
  if(unitMap.size!==registry.units.length||assignments.size!==registry.vehicles.length)throw Error('invalid_scoped_unit_snapshot');
  const members=new Map<string,ScopedVehicle[]>(),unknown:ScopedVehicle[]=[],unassigned:ScopedVehicle[]=[];
  for(const v of cohort){
    const row=assignments.get(v.vehicleId);
    if(!row||!verified.has(v.vehicleId)){unknown.push(v);continue;}
    if(row.currentUnitId===null){unassigned.push(v);continue;}
    let u=unitMap.get(row.currentUnitId),depth=0;
    while(u){
      if(u.archivedAtMs!==null||++depth>3)throw Error('invalid_scoped_unit_snapshot');
      const list=members.get(u.unitId)??[];list.push(v);members.set(u.unitId,list);
      if(u.parentId===null)break;
      const parent=unitMap.get(u.parentId);
      if(!parent)throw Error('invalid_scoped_unit_snapshot');u=parent;
    }
    if(!u)throw Error('invalid_scoped_unit_snapshot');
  }
  const units:ScopedUnit[]=[...members].map(([id,list])=>{
    const u=unitMap.get(id)!;
    return {unitId:id,label:u.label,kind:u.kind,parentId:u.parentId!==null&&members.has(u.parentId)?u.parentId:null,vehicleCount:list.length};
  }).sort((a,b)=>a.label.localeCompare(b.label,'ru')||a.unitId.localeCompare(b.unitId));
  return {organizationId,complete,units,members,unknown,unassigned,accessGranted:false as const};
}
