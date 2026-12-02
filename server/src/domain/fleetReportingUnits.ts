// P5-08: reporting units inside one legal organization, not new employers.
// One primary reporting unit per vehicle; assignment never grants access.
export type UnitKind='branch'|'base'|'group';
type Base={id:string;actorId:string;atMs:number};
export type UnitEvent=Base&(
  |{kind:'unit_created';unitId:string;unitKind:UnitKind;parentId:string|null;label:string}
  |{kind:'unit_renamed';unitId:string;label:string;reason:string}
  |{kind:'unit_archived';unitId:string;reason:string}
  |{kind:'vehicle_assigned';vehicleId:string;unitId:string|null;reason:string}
  |{kind:'responsible_changed';unitId:string;membershipId:string|null;reason:string}
);
type Change<T>={atMs:number;eventId:string;value:T};
type Unit={unitId:string;kind:UnitKind;parentId:string|null;createdAtMs:number;archivedAtMs:number|null;
  labels:Change<string>[];responsibles:Change<string|null>[]};
type Vehicle={vehicleId:string;assignments:Change<string|null>[]};
export class ReportingUnitError extends Error{constructor(public readonly code:string){super(code);}}
function fail(code:string):never{throw new ReportingUnitError(code);}
const text=(v:unknown,n=200):v is string=>typeof v==='string'&&!!v.trim()&&v.length<=n;
const uint=(n:unknown):n is number=>typeof n==='number'&&Number.isSafeInteger(n)&&n>=0;
const last=<T>(a:readonly Change<T>[])=>a[a.length-1];
export function projectFleetReportingUnits(organizationId:string,events:readonly UnitEvent[],asOfMs:number){
  if(!text(organizationId)||!uint(asOfMs)||events.length>20000)fail('invalid_reporting_unit_scope');
  const units=new Map<string,Unit>(),vehicles=new Map<string,Vehicle>(),seen=new Set<string>();
  const live=(id:string)=>{const u=units.get(id);if(!u||u.archivedAtMs!==null)fail('reporting_unit_not_active');return u;};
  const change=<T>(e:UnitEvent,value:T):Change<T>=>({atMs:e.atMs,eventId:e.id,value});
  let previous=-1;
  for(const e of events){
    if(!text(e.id)||seen.has(e.id)||!text(e.actorId)||!uint(e.atMs)||e.atMs<previous||e.atMs>asOfMs)fail('invalid_reporting_unit_event');
    seen.add(e.id);previous=e.atMs;
    switch(e.kind){
      case 'unit_created':{
        if(!text(e.unitId)||units.has(e.unitId)||!text(e.label,120)||!['branch','base','group'].includes(e.unitKind))fail('invalid_reporting_unit');
        const parent=e.parentId===null?null:live(e.parentId);
        // Immutable ancestry, maximum branch -> base -> group.
        // Root bases/groups are allowed for smaller fleets.
        if(parent&&(e.unitKind==='branch'||parent.kind==='group'||(e.unitKind==='base'&&parent.kind!=='branch')))fail('invalid_reporting_unit_parent');
        units.set(e.unitId,{unitId:e.unitId,kind:e.unitKind,parentId:e.parentId,createdAtMs:e.atMs,archivedAtMs:null,
          labels:[change(e,e.label.trim())],responsibles:[]});break;
      }
      case 'unit_renamed':{
        const u=live(e.unitId);
        if(!text(e.label,120)||!text(e.reason,2000)||last(u.labels).value===e.label.trim())fail('invalid_reporting_unit_rename');
        u.labels.push(change(e,e.label.trim()));break;
      }
      case 'unit_archived':{
        const u=live(e.unitId);
        if(!text(e.reason,2000)||[...units.values()].some(x=>x.parentId===u.unitId&&x.archivedAtMs===null)||
          [...vehicles.values()].some(v=>last(v.assignments).value===u.unitId)||
          (u.responsibles.length>0&&last(u.responsibles).value!==null))fail('reporting_unit_not_empty');
        u.archivedAtMs=e.atMs;break;
      }
      case 'vehicle_assigned':{
        if(!text(e.vehicleId)||!text(e.reason,2000))fail('invalid_vehicle_reporting_assignment');
        if(e.unitId!==null)live(e.unitId);
        const v=vehicles.get(e.vehicleId)??{vehicleId:e.vehicleId,assignments:[]};
        if(v.assignments.length&&last(v.assignments).value===e.unitId)fail('reporting_assignment_unchanged');
        v.assignments.push(change(e,e.unitId));vehicles.set(e.vehicleId,v);break;
      }
      case 'responsible_changed':{
        const u=live(e.unitId);
        if(!text(e.reason,2000)||(e.membershipId!==null&&!text(e.membershipId))||
          (u.responsibles.length&&last(u.responsibles).value===e.membershipId))fail('invalid_reporting_responsible');
        // Reference to a membership epoch, not just user ID. Rejoin does
        // not restore old authority. ACL must verify active scope on write.
        u.responsibles.push(change(e,e.membershipId));break;
      }
      default:fail('invalid_reporting_unit_event');
    }
    if(units.size>2000||vehicles.size>5000)fail('reporting_unit_limit');
  }
  return {organizationId,version:events.length,lastEventAtMs:previous<0?null:previous,
    units:[...units.values()].map(u=>({...u,label:last(u.labels).value,recordedResponsibleMembershipId:last(u.responsibles)?.value??null})),
    vehicles:[...vehicles.values()].map(v=>({...v,currentUnitId:last(v.assignments).value})),
    accessGranted:false as const,employmentChanged:false as const};
}
export type ReportingUnitProjection=ReturnType<typeof projectFleetReportingUnits>;
export type UnitWindow={fromMs:number;toMs:number;state:'assigned'|'unassigned'|'unknown';unitId:string|null};
// Reporting attribution is distinct from historical fleet membership.
// Clip again to verified ownership/exposure before computing any metrics.
export function reportingUnitWindows(p:ReportingUnitProjection,vehicleId:string,fromMs:number,toMs:number):UnitWindow[]{
  if(!text(vehicleId)||!uint(fromMs)||!uint(toMs)||toMs<=fromMs)fail('invalid_reporting_period');
  const changes=p.vehicles.find(v=>v.vehicleId===vehicleId)?.assignments??[];
  const result:UnitWindow[]=[];
  let current:string|null|undefined=undefined,cursor=fromMs;
  const push=(to:number)=>{
    if(to<=cursor)return;
    const state=current===undefined?'unknown':current===null?'unassigned':'assigned';
    const unitId=current??null;
    const prev=result[result.length-1];
    if(prev&&prev.state===state&&prev.unitId===unitId&&prev.toMs===cursor)prev.toMs=to;
    else result.push({fromMs:cursor,toMs:to,state,unitId});
    cursor=to;
  };
  for(const c of changes){
    if(c.atMs>=toMs)break;
    if(c.atMs>fromMs)push(c.atMs);
    current=c.value;
  }
  push(toMs);
  return result;
}
